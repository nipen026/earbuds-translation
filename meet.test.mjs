import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {meetServer,meetSetup} from './meet.mjs';
import {pitchMeter,pitchRate} from './voice-pitch.js';
import {translationIssue} from './room.mjs';

test('Preview compares voiced frames at the two stream sample rates across packet boundaries',()=>{
  for(const [rate,hz] of [[16000,120],[24000,215],[16000,285]]){
    const meter=pitchMeter(rate);
    const fixture=Int16Array.from({length:rate},(_,i)=>Math.sin(2*Math.PI*hz*i/rate)*4000);
    for(let i=0;i<fixture.length;i+=777)meter.push(fixture.subarray(i,i+777));
    assert(Math.abs(meter.median()-hz)<1);
  }
});
test('Pitch tuning rejects insufficient evidence and caps playback speed changes',()=>{
  const meter=pitchMeter(16000);
  meter.push(new Int16Array(16000));
  assert.equal(meter.median(),null);
  assert.equal(pitchRate(meter.median(),180),null);
  assert.equal(pitchRate(90,180),null);
  assert.equal(pitchRate(180,181),1);
  assert.equal(pitchRate(180,200),.96);
  assert.equal(pitchRate(200,180),1.04);
});

test('Meet uses Indian English voice matching, suppresses same-language outgoing audio and never offers raw mode',()=>{
  const {setup}=meetSetup({direction:'out',language:'en',accent:'in',match:true});
  assert.match(setup.systemInstruction.parts[0].text,/Indian English/);
  assert.equal(setup.generationConfig.speechConfig,undefined);
  assert.deepEqual(setup.generationConfig.translationConfig,{targetLanguageCode:'en',echoTargetLanguage:false});
  const listener=meetSetup({direction:'in',language:'gu',match:false}).setup;
  assert.equal(listener.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Kore');
  assert.deepEqual(listener.generationConfig.translationConfig,{targetLanguageCode:'gu',echoTargetLanguage:true});
  assert.throws(()=>meetSetup({direction:'out',language:'invalid'}));
  assert.throws(()=>meetServer({key:''}));
});

async function fixture(t){
  const models=[];
  function connect(){
    const model={sent:[],readyState:1,bufferedAmount:0,
      send(raw){this.sent.push(JSON.parse(raw))},
      emit(response){this.onmessage({data:JSON.stringify(response)})},
      close(){this.readyState=3}};
    models.push(model);queueMicrotask(()=>model.onopen());
    return model;
  }
  const room=meetServer({key:'test',connect});
  await new Promise(r=>room.server.listen(0,'127.0.0.1',r));
  t.after(()=>room.terminate());
  const url=new URL(room.hostUrl());
  async function open(direction,options={}){
    const ws=new WebSocket('ws://'+url.host+'/translate',{origin:url.origin});
    const messages=[];
    ws.on('message',(data,binary)=>messages.push(binary?data:JSON.parse(data.toString())));
    await once(ws,'open');
    ws.send(JSON.stringify({direction,token:url.hash.slice(1),consent:true,language:direction==='out'?'en':'gu',...options}));
    return {ws,messages};
  }
  return {open,models,url};
}
const wait=async predicate=>{
  const deadline=Date.now()+3000;
  while(!predicate()){
    if(Date.now()>deadline)assert.fail('Expected event did not arrive');
    await new Promise(resolve=>setTimeout(resolve,10));
  }
};

test('Meet rejects missing consent, incorrect local tokens and duplicate routes before model access',async t=>{
  const {open,models,url}=await fixture(t);
  const page=await fetch(url);
  assert.equal(page.status,200);
  assert(!(await page.text()).includes(url.hash.slice(1)));
  for(const invalid of [{consent:false},{token:'wrong'}]){
    const {messages}=await open('out',invalid);
    await wait(()=>messages.length);
    assert(messages[0].error);
  }
  assert.equal(models.length,0);
  await open('out');
  await wait(()=>models.length===1);
  const other=await open('out');
  await wait(()=>other.messages.length);
  assert.match(other.messages[0].error,/already in use/);
  assert.equal(models.length,1);
});

test('Access check validates the preview configuration and closes without sending audio',async t=>{
  const {models,open}=await fixture(t);
  const opts={match:true,accent:'in'};
  const check=await open('out',{...opts,checkOnly:true});
  await wait(()=>models[0]?.sent.length);
  check.ws.send(Buffer.alloc(3200,5));
  const closed=once(check.ws,'close');
  models[0].emit({setupComplete:{},serverContent:{outputTranscription:{text:'unexpected'}}});
  await closed;
  assert.deepEqual(check.messages,[{verified:true}]);
  assert.equal(models[0].readyState,3);
  assert.deepEqual(models[0].sent,[meetSetup({direction:'out',language:'en',...opts})]);
  await open('out',{...opts,preview:true});
  await wait(()=>models[1]?.sent.length);
  assert.deepEqual(models[1].sent,models[0].sent);
});

test('Denied access points to the Meet launcher without exposing project details',async t=>{
  const {models,open}=await fixture(t);
  for(const opts of [{checkOnly:true},{preview:true,match:true}]){
    const index=models.length;
    const client=await open('out',opts);
    await wait(()=>models[index]?.sent.length);
    const closed=once(client.ws,'close');
    models[index].emit({error:{code:403,status:'PERMISSION_DENIED',message:'private details'}});
    await closed;
    assert.match(client.messages[0].error,/MeetTranslate\.cmd/);
    assert.doesNotMatch(client.messages[0].error,/private details|RemoteCall/);
  }
  assert.match(translationIssue({code:403}),/RemoteCall\.cmd/);
  assert.match(translationIssue({code:403,details:[{reason:'FREE_TIER_VERIFICATION_REQUIRED'}]},true),/requires verification/);
  assert.match(translationIssue({code:403,details:[{reason:'API_KEY_INVALID'}]},true),/rejected the key/);
  assert.match(translationIssue({code:401},true),/one minute/);
  assert.match(translationIssue({code:403,reason:'BILLING_DISABLED'},true),/billing/);
});

test('Voice preview uses a separate matched session, caps input and never replays into the call',async t=>{
  const {models,open}=await fixture(t);
  const invalid=await open('in',{preview:true,match:true});
  await wait(()=>invalid.messages.length);
  assert(invalid.messages[0].error);
  assert.equal(models.length,0);
  const sample=await open('out',{preview:true,match:true,accent:'in'});
  await wait(()=>models[0]?.sent.length);
  assert.equal(models[0].sent[0].setup.generationConfig.speechConfig,undefined);
  models[0].emit({setupComplete:{}});
  await wait(()=>sample.messages[0]?.ready);
  for(let i=0;i<85;i++)sample.ws.send(Buffer.alloc(3200,5));
  sample.ws.send(JSON.stringify({endPreview:true}));
  await wait(()=>models[0].sent.at(-1)?.realtimeInput?.audioStreamEnd);
  assert.equal(models[0].sent.filter(msg=>msg.realtimeInput?.audio).length,80);
  sample.ws.close();
  await wait(()=>models[0].readyState===3);
  const live=await open('out',{match:true,accent:'in'});
  await wait(()=>models[1]?.sent.length);
  assert.deepEqual(models[1].sent,[models[0].sent[0]]);
  models[0].emit({serverContent:{outputTranscription:{text:'late sample'}}});
  models[1].emit({setupComplete:{}});
  await wait(()=>live.messages.length);
  assert.deepEqual(live.messages,[{ready:true}]);
});

test('Only model output goes to the matching Meet route and a quota failure never forwards mic frames',async t=>{
  const {models,open}=await fixture(t);
  const out=await open('out');
  await wait(()=>models[0]?.sent.length);
  const incoming=await open('in');
  await wait(()=>models[1]?.sent.length);
  for(const m of models)m.emit({setupComplete:{}});
  await wait(()=>out.messages[0]?.ready&&incoming.messages[0]?.ready);
  const mic=Buffer.alloc(3200,21),tab=Buffer.alloc(3200,17);
  out.ws.send(mic);incoming.ws.send(tab);
  await wait(()=>models.every(m=>m.sent.length===2));
  for(const [i,raw] of [mic,tab].entries()){
    const audio=models[i].sent[1].realtimeInput.audio;
    assert.equal(audio.mimeType,'audio/pcm;rate=16000');
    assert.deepEqual(Buffer.from(audio.data,'base64'),raw);
    const result=Buffer.alloc(4800,i+1);
    models[i].emit({serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:result.toString('base64')}}]}}});
  }
  await wait(()=>out.messages.length>=2&&incoming.messages.length>=2);
  assert.deepEqual(out.messages[1],Buffer.alloc(4800,1));
  assert.deepEqual(incoming.messages[1],Buffer.alloc(4800,2));
  const closed=once(out.ws,'close');
  models[0].emit({error:{code:429,message:'private project detail'}});
  await closed;
  assert.match(out.messages[2].error,/quota/);
  assert.doesNotMatch(out.messages[2].error,/private project/);
  assert.equal(out.messages.filter(Buffer.isBuffer).length,1);
  assert.equal(incoming.messages.length,2);
});
