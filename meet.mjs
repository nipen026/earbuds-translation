import http from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {WebSocketServer} from 'ws';
import {setup,geminiSocket,translationIssue} from './room.mjs';

const assets=new Map([['/','meet.html'],['/meet.js','meet.js'],['/meet.css','meet.css'],['/mic.js','mic.js']]);
assets.set('/voice-pitch.js','voice-pitch.js');
const accents=new Map([['in','Indian English'],['us','American English'],['uk','British English']]);

export function meetSetup({direction,language,accent,match}){
  if(direction!=='out'&&direction!=='in')throw Error('Invalid direction');
  const config=setup(language,match===true);
  // Only listeners may hear speech already in the selected language.
  config.setup.generationConfig.translationConfig.echoTargetLanguage=direction==='in';
  if(direction==='out'&&language==='en'&&accents.has(accent)){
    const dialect=accents.get(accent);
    config.setup.systemInstruction={parts:[{text:'Translate faithfully for a professional meeting. Use natural '+dialect+' wording and pronunciation. Preserve names, numbers and technical terms.'}]};
  }
  return config;
}

export function meetServer({key,connect=()=>geminiSocket(key)}){
  if(!key)throw Error('Meet translation requires a key');
  const token=randomBytes(24).toString('base64url');
  const origin=()=>'http://127.0.0.1:'+server.address().port;
  const active=new Map();
  const server=http.createServer((req,res)=>{
    if(req.url==='/favicon.ico'){res.writeHead(204);return res.end()}
    const file=assets.get(req.url);
    if(!file||req.headers.host!==new URL(origin()).host||req.method!=='GET'){
      res.writeHead(404);return res.end();
    }
    res.writeHead(200,{
      'Content-Type':(file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html')+'; charset=utf-8',
      'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Permissions-Policy':'microphone=(self),camera=(),display-capture=(self),speaker-selection=(self)',
      'Content-Security-Policy':"default-src 'self'; connect-src 'self' "+origin().replace('http:', 'ws:')+"; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
    });
    res.end(readFileSync(new URL(file,import.meta.url)));
  });
  const wss=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/translate'||req.headers.origin!==origin()||req.headers.host!==new URL(origin()).host||wss.clients.size>=6)return socket.destroy();
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  // Separate sockets, one per route. Only Gemini model output can return to a browser.
  wss.on('connection',client=>{
    let model,direction,ready=false,ended=false,preview=false,flushed=false,frames=0,checking=false;
    const timer=setTimeout(()=>finish('Translation setup timed out. Check the network and API access.'),20000);
    function finish(reason){
      if(ended)return;
      ended=true;
      clearTimeout(timer);
      if(active.get(direction)===client)active.delete(direction);
      try{model?.close()}catch{}
      if(client.readyState===1){
        if(reason)client.send(JSON.stringify({error:reason}));
        client.close();
      }
    }
    const fail=e=>finish(translationIssue(e,true));
    client.on('error',()=>finish());
    client.on('close',()=>finish());
    client.on('message',(data,binary)=>{
      if(ended)return;
      try{
        if(binary){
          if(checking||!ready||data.length!==3200||flushed||(preview&&frames>=80))return;
          frames++;
          if(model.readyState!==1||model.bufferedAmount>96000)return finish('Translation connection stalled.');
          model.send(JSON.stringify({realtimeInput:{audio:{data:data.toString('base64'),mimeType:'audio/pcm;rate=16000'}}}));
          return;
        }
        const msg=JSON.parse(data.toString());
        if(msg.endPreview===true&&preview&&ready&&!flushed){
          flushed=true;
          model.send(JSON.stringify({realtimeInput:{audioStreamEnd:true}}));
          return;
        }
        if(model||msg.token!==token||msg.consent!==true)return finish('Open the private link from MeetTranslate.cmd and confirm consent.');
        direction=msg.direction;
        preview=msg.preview===true;
        checking=msg.checkOnly===true;
        if(checking&&(direction!=='out'||preview))return finish('Invalid access check.');
        if(preview&&(direction!=='out'||msg.match!==true))return finish('Voice preview requires your own microphone and live voice matching.');
        if(active.has(direction))return finish('This direction is already in use. Stop the previous session first.');
        const config=meetSetup(msg);
        active.set(direction,client);
        model=connect();
        model.binaryType='arraybuffer';
        model.onopen=()=>{if(!ended)try{model.send(JSON.stringify(config))}catch(e){fail(e)}};
        model.onerror=model.onclose=fail;
        model.onmessage=event=>{
          if(ended||client.readyState!==1)return;
          try{
            const response=JSON.parse(typeof event.data==='string'?event.data:Buffer.from(event.data).toString());
            if(response.error||response.goAway)return fail(response.error||response.goAway);
            if(checking&&response.setupComplete){
              client.send(JSON.stringify({verified:true}));
              return finish();
            }
            if(response.setupComplete&&!ready){
              clearTimeout(timer);ready=true;client.send(JSON.stringify({ready:true}));
            }
            const content=response.serverContent;
            if(!ready||!content)return;
            if(content.outputTranscription?.text)client.send(JSON.stringify({caption:content.outputTranscription.text}));
            for(const part of content.modelTurn?.parts||[]){
              const audio=part.inlineData;
              if(!audio?.data||!/^audio\/pcm(?:;|$)/i.test(audio.mimeType))continue;
              if(client.bufferedAmount>192000)return finish('Translation playback fell behind.');
              client.send(Buffer.from(audio.data,'base64'),{binary:true});
            }
          }catch(e){fail(e)}
        };
      }catch(e){fail(e)}
    });
  });
  return {server,hostUrl:()=>origin()+'/#'+token,terminate:()=>{
    for(const client of wss.clients)client.terminate();
    server.close();
  }};
}
