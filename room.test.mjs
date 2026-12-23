import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {WebSocket,WebSocketServer} from 'ws';
import {callServer} from './room.mjs';

async function fixture(t){
  const room=callServer(WebSocketServer);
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
    return {ws,wait,join:lang=>ws.send(JSON.stringify({type:'join',consent:true,lang}))};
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
