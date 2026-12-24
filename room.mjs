import http from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {phraseInput,translationOutput} from './translation-stream.mjs';
const secret=()=>randomBytes(24).toString('base64url');
const assets=new Map([['/','index.html'],['/call.js','call.js'],['/mic.js','mic.js'],['/style.css','style.css']]);
const languages=['gu','hi','en'];
// Report a category only. Provider errors may include account or key details.
export function translationIssue(error,meet=false){
  const detail=[error?.code,error?.status,error?.message,error?.reason,
    ...(Array.isArray(error?.details)?error.details.map(item=>item?.reason):[])].join(' ');
  const restart=meet?'Restart MeetTranslate.cmd and enter the key in its hidden prompt.':'The host should restart RemoteCall.cmd and enter the key in its hidden prompt.';
  if(/free.tier.verification.required|verification needed|verify your account/i.test(detail))
    return 'Gemini requires verification. Check the project in Google AI Studio and complete the verification prompt.';
  if(/billing|free.tier.unavailable/i.test(detail))
    return 'Gemini reports a billing or free tier restriction. Check the project status in Google AI Studio before retrying.';
  if(/api.key.(invalid|expired)|api key not valid|leaked|key (was |is )?blocked/i.test(detail))
    return 'Gemini rejected the key. Check for an invalid, expired or blocked key in Google AI Studio. '+restart;
  if(/service.disabled|api.key.service.blocked|api.key.http.referrer.blocked|api.key.ip.address.blocked/i.test(detail))
    return 'Gemini API access is restricted. Check the project and key permissions for server-side Gemini API use in Google AI Studio.';
  if(/\b429\b|resource.exhausted|quota|concurrent|rate.limit/i.test(detail))
    return 'Gemini session or quota limit. Check the host project limits before retrying.';
  if(/\b401\b|unauthenticated/i.test(detail))
    return 'Gemini could not authenticate the key. If it is new, wait one minute and retry. Otherwise check the key. '+restart;
  if(/\b403\b|api.?key|permission.denied|forbidden/i.test(detail))
    return 'Gemini denied access. Check the key and project status in Google AI Studio. '+restart;
  if(/404|not.found|not supported|invalid.argument|model/i.test(detail))
    return 'Gemini rejected the translation setup. Check model and language access for the host project.';
  return 'Gemini did not connect. Check the host internet connection, API access and available sessions.';
}
export function setup(lang,match){
  if(!languages.includes(lang)) throw Error('Invalid language');
  const gen={responseModalities:['AUDIO'],translationConfig:{targetLanguageCode:lang,echoTargetLanguage:false}};
  if(!match)gen.speechConfig={voiceConfig:{prebuiltVoiceConfig:{voiceName:'Kore'}}};
  const systemInstruction={parts:[{text:'Translate each new phrase once. After a pause or a language switch, continue with the new words without restating the previous translation. Preserve deliberate repetitions by the speaker, names, numbers and technical terms.'}]};
  return {setup:{model:'models/gemini-4-live-translate',inputAudioTranscription:{},outputAudioTranscription:{},generationConfig:gen,systemInstruction}};
}
export function geminiSocket(key){
 return new WebSocket('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='+encodeURIComponent(key));
}
export function callServer(WSS,{key='',connect=()=>geminiSocket(key),maxMinutes=15}={}){
 const host=secret(),lobby=new Set();let guest=secret(),publicOrigin='',pair=[null,null],session=null;
 const server=http.createServer((req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
   res.setHeader('Permissions-Policy','microphone=(self),camera=()');
   // Some browsers do not include wss: in connect-src 'self'.
   const socketOrigin=new URL(publicOrigin||local());
   socketOrigin.protocol=socketOrigin.protocol==='https:'?'wss:':'ws:';
   res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' "+socketOrigin.origin+" ws://127.0.0.1:"+server.address().port+"; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
   const path=req.url.split('?')[0],name=assets.get(path);
   if(!name||!['GET','HEAD'].includes(req.method)){res.statusCode=path==='/favicon.ico'?204:404;return res.end()}
   res.setHeader('Content-Type',(name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html')+'; charset=utf-8');
   res.end(readFileSync(new URL(name,import.meta.url)));
 });
 const local=()=>'http://127.0.0.1:'+server.address().port;
 const wss=new WSS({noServer:true,maxPayload:4096,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{
   const origin=req.headers.origin;
   if(req.url!=='/call'||!origin||![local(),publicOrigin].includes(origin)||wss.clients.size>=12)return socket.destroy();
   wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
 });
 function send(p,msg){if(p?.ws.readyState===1)p.ws.send(JSON.stringify(msg))}
 function both(msg){pair.forEach(p=>send(p,msg))}
 function status(){
   const inform=(i,p)=>send(p,{type:'room',host:i===0,live:!!key,maxMinutes,
     invite:i===0&&p.ready&&!pair[1]?(publicOrigin||local())+'/#'+guest:null,remote:!!publicOrigin,
     opened:i===0&&lobby.size>0,peer:!!pair[1-i],peerReady:!!pair[1-i]?.ready,peerLang:pair[1-i]?.lang,
     listening:!!pair[1]?.listenOnly});
   pair.forEach((p,i)=>{if(p)inform(i,p)});
   for(const p of lobby)inform(1,p);
 }
 function expireLobby(reason){
   for(const p of lobby)p.ws.close(1008,reason);
   lobby.clear();
 }
 function renew(){
   guest=secret();
   expireLobby('Invite replaced');
 }
 function stopTranslation(){
   const old=session;session=null;
   if(old){clearTimeout(old.timeout);clearTimeout(old.setupTimer);
     for(const socket of old.sockets)try{socket.close()}catch{}
   }
 }
 function end(reason){
   stopTranslation();
   pair.forEach(p=>{if(p){p.ready=false;p.lang=null;p.muted=false}});
   both({type:'stopped',reason});status()
 }
 function deliver(p,data){
   if(p.ws.readyState!==1||p.ws.bufferedAmount>192000)return end('Connection too slow. Join again.');
   p.ws.send(data,{binary:true});
 }
 function start(){
   if(session||!pair.every(p=>p?.ready))return;
   if(key&&pair[0].lang===pair[1].lang)return end('Choose two different listening languages and join again.');
   const current=session={sockets:[],inputs:[],running:false,ok:0};
   const count=pair[1].listenOnly?1:2;
   function pause(reason){
     if(session!==current)return;
     stopTranslation();
     // Keep both participants seated. No microphone frames are forwarded while paused.
     session={paused:true,sockets:[],timeout:setTimeout(()=>end('Translation retry expired. Please rejoin.'),120000)};
     both({type:'paused',reason});
   }
   function run(){
     if(session!==current||current.running)return;
     clearTimeout(current.setupTimer);current.running=true;
     current.timeout=setTimeout(()=>end('Time limit reached. Press Join to start another session.'),maxMinutes*60000);
     both({type:'talk',rate:key?24000:16000});
   }
   if(!key)return run();
   both({type:'connecting'});
   current.setupTimer=setTimeout(()=>pause('No response from Gemini. Check the host network and API access.'),18000);
   for(const [i,p] of pair.slice(0,count).entries()){
     const other=pair[1-i];
     const failed=error=>pause(translationIssue(error));
     let ws;
     try{ws=connect()}catch(error){return failed(error)}
     current.sockets.push(ws);ws.binaryType='arraybuffer';
     current.inputs.push(phraseInput(ws));
     const output=translationOutput();
     let ready=false;
     ws.onopen=()=>{
       if(session!==current)return;
       try{ws.send(JSON.stringify(setup(other.lang,p.match&&other.match)))}catch(error){failed(error)}
     };
     ws.onerror=ws.onclose=failed;
     ws.onmessage=e=>{
       if(session!==current)return;
       try{
         const msg=JSON.parse(typeof e.data==='string'?e.data:Buffer.from(e.data).toString());
         if(msg.error||msg.goAway)return failed(msg.error||msg.goAway);
         if(msg.setupComplete&&!ready){ready=true;if(++current.ok===count)run()}
         const s=msg.serverContent;
         if(!s||!current.running)return;
         if(s.inputTranscription?.text)send(p,{type:'source',text:s.inputTranscription.text});
         const {caption,audio}=output(s);
         if(caption)send(other,{type:'translation',text:caption});
         for(const chunk of audio)deliver(other,chunk);
         // A sentence boundary never ends the call.
       }catch{failed()}
     };
   }
 }
 wss.on('connection',(ws,req)=>{
   let p=null,i;
   const timer=setTimeout(()=>ws.close(1008),6000);
   ws.alive=true;ws.on('pong',()=>ws.alive=true);ws.on('error',()=>ws.terminate());
   ws.on('close',()=>{
     clearTimeout(timer);
     if(lobby.delete(p)){status();return}
     if(p&&pair[i]===p){
       pair[i]=null;
       // A host page refresh before a call starts must not revoke a pending invitation.
       if(!i&&!session){status();return}
       renew();
       if(!i&&pair[1]){const other=pair[1];pair[1]=null;other.ws.close(1000,'Host left')}
       end('The other person disconnected. Start the room again to get a fresh invite.');
     }
   });
   ws.on('message',(data,binary)=>{
     try{
       if(!p){
         if(binary)return ws.close(1008);
         const msg=JSON.parse(data.toString());
         if(msg.token===host&&req.headers.origin===local())i=0;
         else if(msg.token===guest)i=1;
         else return ws.close(1008,'Invalid invite');
         if(pair[i])return ws.close(1008,'Seat already in use');
         clearTimeout(timer);p={ws,ready:false,muted:false};
         if(i===0)pair[0]=p;
         else lobby.add(p);
         status();return
       }
       // A preview, in-app browser or accidental reload must never claim a seat.
       let msg;
       if(lobby.has(p)){
         if(binary)return;
         msg=JSON.parse(data.toString());
         if(msg.type!=='join'||msg.consent!==true||!languages.includes(msg.lang))return;
         if(!pair[0]?.ready){send(p,{type:'blocked',reason:'The host needs to start the room again. Wait for the host, then tap Join call.'});return}
         if(key&&pair[0].lang===msg.lang){send(p,{type:'blocked',reason:'Select a different listening language from the host.'});return}
         if(pair[1])return ws.close(1008,'Seat already in use');
         lobby.delete(p);pair[1]=p;
         expireLobby('Seat already in use');
       }
       if(pair[i]!==p)return;
       if(binary){
         if(!session?.running||!p.ready||p.muted||p.listenOnly||data.length!==3200)return;
         const now=Date.now();
         if(!p.since||now-p.since>1000){p.since=now;p.count=0}
         if(++p.count>24)return end('Audio stalled. Rejoin on a faster connection.');
         if(!key)return deliver(pair[1-i],data);
         const out=session.sockets[i];
         if(out.readyState!==1||out.bufferedAmount>180000)return end('Audio connection is too slow.');
         session.inputs[i](data);return
       }
       msg??=JSON.parse(data.toString());
       if(msg.type==='join'&&!p.ready&&msg.consent===true&&languages.includes(msg.lang)){
         p.ready=true;p.lang=msg.lang;p.match=msg.match===true;
         p.listenOnly=i===1&&msg.listenOnly===true;status();start();
       }else if(msg.type==='retryTranslation'&&i===0&&session?.paused){
         stopTranslation();start();
       }else if(msg.type==='listenOnly'&&i===1&&session?.paused&&!p.listenOnly){
         p.listenOnly=true;status();both({type:'listenerReady'});
       }else if(msg.type==='mute'&&p.ready){
         p.muted=!!msg.muted;send(pair[1-i],{type:'muted',muted:p.muted});
       }else if(msg.type==='leave'){
         if(i===0){
           const other=pair[1];pair[1]=null;renew();
           if(other)other.ws.close(1000,'Host ended call');
           end('Call ended. Start the room again for a fresh invite.');
         }else ws.close(1000,'Guest left');
       }else if(msg.type==='reset'&&i===0&&!pair[1]){renew();status()}
     }catch{if(p&&pair[i]===p)end('Call interrupted. Check the connection and rejoin.');else ws.close(1008)}
   })
 });
 const heartbeat=setInterval(()=>{for(const ws of wss.clients){if(!ws.alive)ws.terminate();else{ws.alive=false;ws.ping()}}},12000);
 heartbeat.unref();server.on('close',()=>clearInterval(heartbeat));
 return {server,hostUrl:()=>local()+'/#'+host,setOrigin:url=>{publicOrigin=url;status()},terminate:()=>{for(const ws of wss.clients)ws.terminate();server.close()}};
}
