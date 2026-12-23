'use strict';
const $=id=>document.getElementById(id);
const media=navigator.mediaDevices;
const token=location.hash.slice(1);
const routes=new Map();
let cable='',active=false,generation=0;
const virtual=/vb-audio|\bcable (input|output)|voicemeeter|stereo mix|loopback|what u hear/i;
const explicit=d=>d.deviceId&&!['default','communications'].includes(d.deviceId);
const cablePlayback=d=>d.kind==='audiooutput'&&/\bCABLE Input\b/i.test(d.label)&&/VB-Audio/i.test(d.label);
const physical=(d,kind)=>explicit(d)&&d.kind===kind&&!virtual.test(d.label);
const notice=(msg,error=false)=>{$('notice').textContent=msg;$('notice').classList.toggle('error',error)};
function refresh(){
  for(const id of ['mic','ears','language','incoming','match','scan'])$(id).disabled=active;
  $('accent').disabled=active||$('language').value!=='en';
  $('others').disabled=active||$('incoming').value==='off';
  $('start').disabled=active||!cable||!$('mic').value||!$('ears').value||!$('routing').checked||!$('consent').checked;
  $('start').hidden=active;
  $('stop').hidden=!active;
  $('checks').hidden=active;
  $('mute').hidden=!active||!routes.get('out')?.live;
  if(!active&&!$('start').disabled)notice('Ready. Keep Meet muted until translation is live.');
}
for(const id of ['routing','consent','language','incoming','mic','ears','match','others','accent'])$(id).onchange=refresh;
function choices(id,list){
  const before=$(id).value;
  $(id).replaceChildren(...list.map(d=>new Option(d.label,d.deviceId)));
  if(list.some(d=>d.deviceId===before))$(id).value=before;
}
function checkDevices(list){
  if(list.some(d=>d.kind==='audiooutput'&&!explicit(d)&&virtual.test(d.label)))
    throw Error('Set Windows default and communications playback to your headphones, then check devices again.');
  if(!list.some(d=>d.deviceId===cable&&explicit(d)&&cablePlayback(d))||
     !list.some(d=>explicit(d)&&d.kind==='audioinput'&&/\bCABLE Output\b/i.test(d.label)&&/VB-Audio/i.test(d.label)))
    throw Error('VB-CABLE was not detected. Install it, restart Windows and use Check audio devices again.');
  if(!list.some(d=>physical(d,'audioinput')&&d.deviceId===$('mic').value)||
     !list.some(d=>physical(d,'audiooutput')&&d.deviceId===$('ears').value))
    throw Error('Connect a physical microphone and earbuds, then check devices again.');
}
$('scan').onclick=async()=>{
  if(active)return;
  cable='';$('routing').checked=false;refresh();$('scan').disabled=true;
  try{
    if(!media||!window.AudioContext||!AudioContext.prototype.setSinkId)throw Error('Open the private address in current desktop Chrome on Windows.');
    const permission=await media.getUserMedia({audio:true});
    const list=await media.enumerateDevices().finally(()=>permission.getTracks().forEach(t=>t.stop()));
    choices('mic',list.filter(d=>physical(d,'audioinput')));
    choices('ears',list.filter(d=>physical(d,'audiooutput')));
    cable=list.find(d=>explicit(d)&&cablePlayback(d))?.deviceId||'';
    checkDevices(list);
    $('devices').textContent='CABLE Input → CABLE Output detected. Verify both physical devices below.';
    notice('Confirm the two checks to start.');
  }catch(e){
    cable='';$('devices').textContent=e.name==='NotAllowedError'?'Allow microphone access in Chrome and try again.':e.message;
    notice($('devices').textContent,true);
  }finally{refresh()}
};
function closeRoute(direction){
  const r=routes.get(direction);
  if(!r)return;
  routes.delete(direction);
  clearTimeout(r.timer);
  r.socket?.close();
  if(r.node)r.node.port.onmessage=null;
  r.stream?.getTracks().forEach(t=>t.stop());
  for(const c of [r.input,r.output])if(c)c.close().catch(()=>{});
  $(direction+'State').textContent='Off';
  $(direction+'Level').value=0;
  $(direction+'Source').value=0;
  $(direction+'Caption').textContent='';
}
function stop(msg,error=false){
  active=false;generation++;
  closeRoute('out');closeRoute('in');
  $('status').textContent=error?'Stopped':'Setup';
  $('routing').checked=$('consent').checked=false;
  $('mute').textContent='Mute my translation';
  refresh();notice(msg,error);
}
function fail(r,msg){
  if(routes.get(r.id)===r)stop((r.id==='out'?'You → Meet. ':'Meet → You. ')+msg+' Both routes stopped. Keep Meet muted.',true);
}
function playback(r,raw){
  if(!r.live||r.output.sinkId!==r.sink)return fail(r,'Playback device changed.');
  const pcm=new Int16Array(raw);
  if(!pcm.length)return;
  const buffer=r.output.createBuffer(1,pcm.length,24000);
  const values=buffer.getChannelData(0);
  let peak=0;
  for(let i=0;i<values.length;i++){
    values[i]=pcm[i]/32768;
    peak=Math.max(peak,Math.abs(values[i]));
  }
  const sound=r.output.createBufferSource();
  sound.buffer=buffer;sound.connect(r.output.destination);
  const now=r.output.currentTime;
  const at=Math.max(now+.05,r.next);
  if(at-now>6)return fail(r,'Playback fell behind.');
  sound.start(at);r.next=at+buffer.duration;
  $(r.id+'Level').value=Math.min(1,peak*3);
  sound.onended=()=>{if(routes.get(r.id)===r&&r.output.currentTime>=r.next-.01)$(r.id+'Level').value=0};
}
function beginWhenReady(){
  const expected=$('incoming').value==='off'?1:2;
  if(routes.size!==expected||[...routes.values()].some(r=>!r.ready))return;
  for(const r of routes.values()){
    if(r.live)continue;
    r.live=true;
    r.source.connect(r.node);
    $(r.id+'State').textContent='Live';
  }
  $('status').textContent='Live';
  $('mute').textContent='Mute my translation';
  notice('Translation is live. Confirm CABLE Output in Meet before unmuting. Stop here before leaving Meet.');
  refresh();
}
function connect(r){
  const out=r.id==='out';
  const ws=r.socket=new WebSocket('ws://'+location.host+'/translate');
  ws.binaryType='arraybuffer';
  ws.onopen=()=>{
    if(routes.get(r.id)!==r)return;
    ws.send(JSON.stringify({token,direction:r.id,consent:true,language:$(out?'language':'incoming').value,
      accent:$('accent').value,match:$(out?'match':'others').checked}));
  };
  ws.onclose=()=>fail(r,'Connection closed. Check the local launcher and Gemini access.');
  ws.onmessage=event=>{
    if(routes.get(r.id)!==r)return;
    try{
      if(typeof event.data!=='string')return playback(r,event.data);
      const msg=JSON.parse(event.data);
      if(msg.error)return fail(r,msg.error);
      if(msg.ready){r.ready=true;clearTimeout(r.timer);beginWhenReady()}
      if(msg.caption){
        const el=$(r.id+'Caption');
        el.textContent=(el.textContent+msg.caption).slice(-1000);el.scrollTop=el.scrollHeight;
      }
    }catch{fail(r,'Could not play translated audio.')}
  };
}
async function route(id,request){
  const outgoing=id==='out';
  const r={id,next:0,sink:outgoing?cable:$('ears').value};
  routes.set(id,r);
  $(id+'Caption').textContent='';$(id+'State').textContent='Starting';
  r.timer=setTimeout(()=>fail(r,'Setup timed out. Check permissions and API access.'),45000);
  const current=()=>routes.get(id)===r;
  try{
    const stream=await request;
    if(!current()){stream.getTracks().forEach(t=>t.stop());return}
    r.stream=stream;
    const audio=stream.getAudioTracks()[0];
    if(!audio)throw Error('Select the Meet tab with Share tab audio enabled.');
    if(outgoing){
      if(audio.getSettings().deviceId!==$('mic').value)throw Error('The selected microphone could not be verified.');
    }else{
      const video=stream.getVideoTracks()[0];
      if(video?.getSettings().displaySurface!=='browser')throw Error('Share a browser tab only. Screen and window capture are disabled.');
      video.enabled=false;
      if(audio.getSettings().suppressLocalAudioPlayback===false)throw Error('Local tab playback could not be suppressed. Use desktop Chrome.');
    }
    for(const track of stream.getTracks())track.onended=()=>fail(r,'Audio device or shared tab disconnected.');
    await media.enumerateDevices().then(checkDevices);
    if(!current())return;
    // No source node ever connects to a speaker or cable. Only model responses use r.output.
    r.input=new AudioContext({sinkId:{type:'none'}});
    r.output=new AudioContext({latencyHint:'interactive'});
    await r.output.setSinkId(r.sink);
    if(!current())return;
    if(r.output.sinkId!==r.sink)throw Error('The requested output device is unavailable.');
    r.output.onsinkchange=()=>{if(current()&&r.output.sinkId!==r.sink)fail(r,'Playback device changed.')};
    await Promise.all([r.input.resume(),r.output.resume(),r.input.audioWorklet.addModule('/mic.js')]);
    if(!current())return;
    r.source=r.input.createMediaStreamSource(new MediaStream([audio]));
    r.node=new AudioWorkletNode(r.input,'capture',{channelCount:1,channelCountMode:'explicit'});
    const silence=r.input.createGain();silence.gain.value=0;
    r.node.connect(silence).connect(r.input.destination);
    r.node.onprocessorerror=()=>fail(r,'Audio capture stopped.');
    r.node.port.onmessage=event=>{
      if(!current()||!r.live||r.socket.readyState!==1)return;
      if(r.socket.bufferedAmount>64000)return fail(r,'Connection too slow.');
      let peak=0;
      for(let i=0;i<event.data.length;i+=4)peak=Math.max(peak,Math.abs(event.data[i]));
      $(id+'Source').value=Math.min(1,peak/10000);
      r.socket.send(event.data);
    };
    connect(r);
  }catch(e){
    fail(r,e.name==='NotAllowedError'?'Permission was not granted. Allow the mic and select the Meet tab with audio.':e.message);
  }
}
function startMic(){
  return route('out',media.getUserMedia({audio:{deviceId:{exact:$('mic').value},echoCancellation:true,noiseSuppression:true},video:false}));
}
$('start').onclick=()=>{
  if(active||$('start').disabled)return;
  active=true;generation++;refresh();$('status').textContent='Connecting';
  notice('Keep Meet muted. Waiting for audio and Gemini…');
  try{
    if($('incoming').value!=='off'){
      if(!media.getDisplayMedia)throw Error('Tab audio requires desktop Chrome.');
      route('in',media.getDisplayMedia({
        video:true,audio:{suppressLocalAudioPlayback:true},selfBrowserSurface:'exclude',
        surfaceSwitching:'exclude',systemAudio:'exclude',monitorTypeSurfaces:'exclude'
      }));
    }
    startMic();
  }catch(e){stop(e.message,true)}
};
$('mute').onclick=()=>{
  if(!active)return;
  if(routes.has('out')){
    closeRoute('out');$('status').textContent='Mic off';
    $('mute').textContent='Resume my translation';
    notice('Your microphone is off. Incoming translation stays active if enabled.');
  }else{
    $('mute').hidden=true;
    notice('Reconnecting your microphone…');
    startMic();
  }
};
$('stop').onclick=()=>stop('Translation stopped. Keep Meet muted or leave the meeting.');
window.onpagehide=()=>stop('Translation stopped.');
media?.addEventListener('devicechange',async()=>{
  if(!active)return;
  const before=generation;
  try{checkDevices(await media.enumerateDevices())}
  catch{if(active&&generation===before)stop('Audio devices changed. Mute Meet and check devices again.',true)}
});
refresh();
