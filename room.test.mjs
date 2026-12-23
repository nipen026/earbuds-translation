import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {WebSocket,WebSocketServer} from 'ws';
import {callServer} from './room.mjs';

async function fixture(t,options){
  const room=callServer(WebSocketServer,options);
  await new Promise(resolve=>room.server.listen(0,'127.0.0.1',resolve));
  const host=new URL(room.hostUrl());
  const remote='https://guest.example';
  room.setOrigin(remote);
  const sockets=[];
  t.after(()=>{for(const ws of sockets)ws.terminate();room.terminate()});
  async function open(url){
    const target=new URL(url);
    const ws=new WebSocket('ws://'+host.host+'/call',{origin:target.origin});
    sockets.push(ws);
    const history=[];
    ws.on('message',(data,binary)=>history.push(binary?data:JSON.parse(data.toString())));
    await once(ws,'open');
    ws.send(JSON.stringify({token:target.hash.slice(1)}));
    const wait=async predicate=>{
      while(!history.some(predicate))await once(ws,'message',{signal:AbortSignal.timeout(2500)});
      return history.splice(history.findIndex(predicate),1)[0];
    };
    return {ws,wait,history,join:(lang,listenOnly=false)=>ws.send(JSON.stringify({type:'join',consent:true,lang,listenOnly}))};
  }
  const a=await open(host);
  const initial=await a.wait(x=>x.type==='room');
  assert.equal(initial.invite,null);
  a.join('gu');
  const {invite}=await a.wait(x=>x.invite);
  assert.equal(new URL(invite).origin,remote);
  return {a,open,invite,host,remote};
}
test('Guest previews, refresh and a second tab do not block the real caller',{timeout:9000},async t=>{
  const {a,open,invite,host,remote}=await fixture(t);
  const response=await fetch(host.origin+'/?from=messenger');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-security-policy'),/wss:\/\/guest\.example/);
  const preview=await open(invite);
  await preview.wait(x=>x.peerReady);
  const original=await a.wait(x=>x.opened);
  assert.equal(original.invite,invite);
  preview.ws.close();
  await a.wait(x=>x.type==='room'&&!x.opened&&x.invite===invite);
  const otherTab=await open(invite);
  await otherTab.wait(x=>x.peerReady);
  const b=await open(invite);
  assert.equal((await b.wait(x=>x.peerReady)).peerLang,'gu');
  const lost=once(otherTab.ws,'close');
  b.join('en');
  assert.equal((await lost)[0],1008);
  for(const p of [a,b])await p.wait(x=>x.type==='talk');
  const frame=Buffer.alloc(3200,31);
  a.ws.send(frame);
  assert.deepEqual(await b.wait(Buffer.isBuffer),frame);
  b.ws.send(frame);
  assert.deepEqual(await a.wait(Buffer.isBuffer),frame);
  a.ws.send(JSON.stringify({type:'leave'}));
  await a.wait(x=>x.type==='stopped');
  a.join('gu');
  const next=await a.wait(x=>x.invite&&x.invite!==invite);
  assert.equal(new URL(next.invite).origin,remote);
  const stale=await open(invite);
  assert.equal((await once(stale.ws,'close'))[0],1008);
});
test('A pre-call host refresh preserves the guest invitation',{timeout:9000},async t=>{
  const {a,open,invite,host}=await fixture(t);
  const b=await open(invite);
  await b.wait(x=>x.peerReady);
  a.ws.close();
  await b.wait(x=>x.type==='room'&&!x.peerReady);
  const nextHost=await open(host);
  await nextHost.wait(x=>x.type==='room');
  nextHost.join('hi');
  await b.wait(x=>x.peerReady&&x.peerLang==='hi');
  b.join('en');
  await nextHost.wait(x=>x.type==='talk');
  await b.wait(x=>x.type==='talk');
});
test('Listener without a microphone receives host audio but cannot send frames',{timeout:5000},async t=>{
  const {a,open,invite}=await fixture(t);
  const b=await open(invite);
  b.join('en',true);
  for(const side of [a,b]){
    await side.wait(x=>x.listening);
    await side.wait(x=>x.type==='talk');
  }
  const frame=Buffer.alloc(3200,19);
  a.ws.send(frame);
  assert.deepEqual(await b.wait(Buffer.isBuffer),frame);
  b.ws.send(frame);
  b.ws.send(JSON.stringify({type:'mute',muted:true}));
  await a.wait(x=>x.type==='muted');
  assert(!a.history.some(Buffer.isBuffer));
});
test('Failed translation keeps seats, pauses audio and allows a one-stream retry',{timeout:5000},async t=>{
  const sockets=[];
  const connect=()=>{
    const socket={readyState:1,bufferedAmount:0,close(){this.readyState=3},sent:[],
      send(data){this.sent.push(JSON.parse(data))}};
    sockets.push(socket);
    queueMicrotask(()=>socket.onopen());
    return socket;
  };
  const {a,open,invite}=await fixture(t,{key:'mock',connect});
  const b=await open(invite);
  b.join('en');
  await a.wait(x=>x.type==='connecting');
  assert.equal(sockets.length,2);
  sockets[1].onclose({code:1011,reason:'quota exceeded private details'});
  for(const side of [a,b]){
    const paused=await side.wait(x=>x.type==='paused');
    assert.match(paused.reason,/quota/);
    assert.doesNotMatch(paused.reason,/private details/);
  }
  a.ws.send(Buffer.alloc(3200,8));
  a.ws.send(JSON.stringify({type:'mute',muted:false}));
  await b.wait(x=>x.type==='muted');
  assert(sockets.every(s=>s.readyState===3&&s.sent.length===1));
  assert(!b.history.some(Buffer.isBuffer));
  b.ws.send(JSON.stringify({type:'listenOnly'}));
  await a.wait(x=>x.type==='listenerReady');
  a.ws.send(JSON.stringify({type:'retryTranslation'}));
  await a.wait(x=>x.type==='connecting');
  assert.equal(sockets.length,3);
  assert.equal(sockets[2].sent[0].setup.generationConfig.translationConfig.targetLanguageCode,'en');
  sockets[0].onclose({code:1000});
  sockets[2].onmessage({data:JSON.stringify({setupComplete:{}})});
  for(const side of [a,b]){
    await side.wait(x=>x.type==='talk');
    assert(!side.history.some(x=>x.type==='stopped'));
  }
  const audio=Buffer.alloc(4800,25);
  sockets[2].onmessage({data:JSON.stringify({serverContent:{modelTurn:{parts:[
    {inlineData:{mimeType:'audio/pcm',data:audio.toString('base64')}}
  ]}}})});
  assert.deepEqual(await b.wait(Buffer.isBuffer),audio);
});
for(const sampleRate of [16000,44100,48000]){
  test('Capture produces 10 exact PCM frames per second at '+sampleRate+' Hz',()=>{
    const frames=[];
    let Processor;
    vm.runInNewContext(readFileSync(new URL('./mic.js',import.meta.url),'utf8'),{
      sampleRate,registerProcessor:(_,cls)=>Processor=cls,
      AudioWorkletProcessor:class{port={postMessage:frame=>frames.push(frame.slice())}}
    });
    const mic=new Processor();
    for(let i=0;i<sampleRate;i+=128)mic.process([[new Float32Array(Math.min(sampleRate-i,128)).fill(0.5)]]);
    assert.equal(frames.length,10);
    assert(frames.every(frame=>frame.byteLength===3200&&frame.every(x=>x===16384)));
  });
}
