import {pitchMeter,pitchRate} from './voice-pitch.js';
const $=id=>document.getElementById(id);
const media=navigator.mediaDevices;
const token=location.hash.slice(1);
const routes=new Map();
let cable='',active=false,generation=0,second=null,previewing=false;
let started=false;
let checking=false,scanning=false;
let adjustment=1;
function clearPitch(){
  adjustment=1;
  $('tune').checked=false;
  $('tuneRow').hidden=true;
  $('pitchResult').textContent='The preview also checks your pitch locally. No recording is saved.';
}
function comparePitch(r){
  const original=r.micPitch.median(),translated=r.modelPitch.median();
  const factor=pitchRate(original,translated);
  clearPitch();
  if(!factor){
    $('pitchResult').textContent='No reliable pitch comparison. Try a longer sentence in a quiet room.';
    return;
  }
  const summary='Typical pitch was '+Math.round(original)+' Hz for you and '+Math.round(translated)+' Hz for the translation. ';
  if(factor===1){
    $('pitchResult').textContent=summary+'No adjustment needed.';
    return;
  }
  adjustment=factor;
  $('pitchResult').textContent=summary+'Try '+(factor<1?'lowering':'raising')+' pitch and speed by '+Math.abs(100-factor*100).toFixed(1)+'%. Listen again before using it.';
  $('tuneRow').hidden=false;
}
function showDetails(show){
  $('details').hidden=!show;
  $('toggle').textContent=show?'Hide details':'Show details';
  $('toggle').setAttribute('aria-expanded',String(show));
}
$('toggle').onclick=()=>showDetails($('details').hidden);
const virtual=/vb-audio|\bcable (input|output)|voicemeeter|stereo mix|loopback|what u hear/i;
const explicit=d=>d.deviceId&&!['default','communications'].includes(d.deviceId);
const cablePlayback=d=>d.kind==='audiooutput'&&/\bCABLE Input\b/i.test(d.label)&&/VB-Audio/i.test(d.label);
const physical=(d,kind)=>explicit(d)&&d.kind===kind&&!virtual.test(d.label);
const notice=(msg,error=false)=>{$('notice').textContent=msg;$('notice').classList.toggle('error',error)};
const useCable=()=>$('incoming').value!=='off'&&$('source').value==='cable';
function findSecondCable(list){
  // A 16-channel endpoint on the main cable is not an independent return path.
  for(const letter of ['A','B','C','D']){
    const end=(kind,side)=>list.find(d=>explicit(d)&&d.kind===kind&&/VB-Audio/i.test(d.label)&&
      d.label.toUpperCase().includes('CABLE-'+letter+' '+side));
    const input=end('audiooutput','INPUT'),output=end('audioinput','OUTPUT');
    if(input&&output&&input.deviceId!==cable)return {speaker:input.label,deviceId:output.deviceId,outputId:input.deviceId};
  }
  return null;
}
function routeGuide(){
  const original=$('incoming').value==='off';
  $('sourceLabel').hidden=$('source').hidden=!second||original;
  const missing=useCable()&&!second;
  $('source').disabled=active||original;
  $('routeHint').classList.toggle('error',missing);
  $('signalLabel').textContent=useCable()?'Return cable signal':'Meet tab signal';
  const hint=original?'Use earbuds as Meet speakers. No tab sharing or incoming translation.':
    missing?'Check devices with an additional VB-CABLE A, B, C or D installed. The standard cable is reserved for your voice.':
    useCable()?'Set Meet speakers to '+second.speaker+'. Keep other apps off that cable. No tab sharing.':
    'Use earbuds as Meet speakers. Choose the Meet tab with Share tab audio when prompted.';
  $('guideRoute').textContent=$('routeHint').textContent=hint;
  return missing;
}
function refresh(){
  const missing=routeGuide();
  const busy=active||checking||scanning;
  for(const id of ['mic','ears','language','incoming','match','scan','quiet','tune','access'])$(id).disabled=busy;
  $('accent').disabled=busy||$('language').value!=='en';
  $('others').disabled=active||$('incoming').value==='off';
  const ready=!!(cable&&$('mic').value&&$('ears').value);
  $('start').disabled=busy||!ready||missing||!$('routing').checked||!$('consent').checked;
  $('preview').disabled=!previewing&&(busy||!ready||!$('match').checked);
  $('preview').textContent=previewing?'Stop preview':'Preview my translated voice';
  $('destination').textContent=previewing?'Preview to headphones':'To virtual mic';
  $('start').hidden=active;
  $('stop').hidden=!active;
  $('checks').hidden=active;
  const shareable=started&&!useCable()&&$('incoming').value!=='off';
  $('toggle').hidden=!started;
  $('mute').hidden=!started;
  $('mute').disabled=routes.has('out')&&!routes.get('out').live;
  $('mute').textContent=routes.has('out')?'Mute my translation':'Resume my translation';
  $('sharing').hidden=$('sharingHint').hidden=!shareable;
  $('sharing').textContent=routes.has('in')?'Stop tab sharing':'Share Meet tab';
  $('sharing').disabled=routes.has('in')&&!routes.get('in').live;
  if(started)$('status').textContent=(routes.get('out')?.live?'Mic live':'Mic off')+(shareable?(routes.get('in')?.live?' · Sharing tab':' · Tab off'):'');
  if(!busy&&ready){
    if(missing)notice($('routeHint').textContent,true);
    else notice($('start').disabled?'Confirm the two checks to start.':'Ready. Keep Meet muted until translation is live.');
  }
}
function accessResult(text,error=false){
  $('accessResult').textContent=text;
  $('accessResult').classList.toggle('error',error);
  $('accessHelp').hidden=!error;
}
function outgoingConfig(){
  return {token,direction:'out',consent:true,language:$('language').value,
    accent:$('accent').value,match:$('match').checked};
}
$('access').onclick=()=>{
  if(active||checking||scanning)return;
  checking=true;refresh();
  accessResult('Checking Gemini Live Translate. No microphone or tab audio is sent…');
  let socket,finished=false;
  const timer=setTimeout(()=>done('Access check timed out. Check your network and try again.'),23000);
  function done(message,success=false){
    if(finished)return;
    finished=true;clearTimeout(timer);socket?.close();
    checking=false;refresh();
    accessResult(message,!success);
    if(success&&$('previewHint').classList.contains('error')){
      $('previewHint').classList.remove('error');
      $('previewHint').textContent='Retry preview when ready. It sends up to 8 seconds of your speech to Gemini.';
    }
  }
  try{
    socket=new WebSocket('ws://'+location.host+'/translate');
    socket.onopen=()=>socket.send(JSON.stringify({...outgoingConfig(),checkOnly:true}));
    socket.onmessage=event=>{
      const msg=JSON.parse(event.data);
      if(msg.verified)done('Gemini access confirmed for one session. Check audio devices, then preview your voice.',true);
      else if(msg.error)done(msg.error);
    };
    socket.onclose=()=>done('Connection closed. Open the private link from the running MeetTranslate.cmd window.');
  }catch{done('Could not connect. Restart MeetTranslate.cmd and use its new link.')}
};
for(const id of ['routing','consent','language','incoming','mic','ears','match','others','accent','source','quiet'])$(id).onchange=()=>{
  if(['language','match','accent'].includes(id))accessResult('Voice or language changed. Check Gemini access again for these settings.');
  if(['mic','match','accent','language','quiet'].includes(id))clearPitch();
  if(['incoming','source','ears','mic'].includes(id))$('routing').checked=false;
  if(['incoming','source','match','others'].includes(id))$('consent').checked=false;
  refresh();
};
function choices(id,list){
  const before=$(id).value;
  $(id).replaceChildren(...list.map(d=>new Option(d.label,d.deviceId)));
  if(list.some(d=>d.deviceId===before))$(id).value=before;
}
function checkDevices(list,verifyReturn=true){
  const wrong=list.find(d=>d.kind==='audiooutput'&&!explicit(d)&&virtual.test(d.label));
  if(wrong)throw Error('Windows '+(wrong.deviceId==='communications'?'communications':'default')+' playback uses '+wrong.label+'. Set it to your headphones in Sound → Playback, then check devices again.');
  if(verifyReturn&&!previewing&&useCable()){
    const pair=findSecondCable(list);
    if(!pair||pair.deviceId!==second?.deviceId||pair.outputId!==second?.outputId)throw Error('The return cable changed. Check audio devices again.');
  }
  if(!list.some(d=>d.deviceId===cable&&explicit(d)&&cablePlayback(d))||
     !list.some(d=>explicit(d)&&d.kind==='audioinput'&&/\bCABLE Output\b/i.test(d.label)&&/VB-Audio/i.test(d.label)))
    throw Error('VB-CABLE was not detected. Install it, restart Windows and use Check audio devices again.');
  if(!list.some(d=>physical(d,'audioinput')&&d.deviceId===$('mic').value)||
     !list.some(d=>physical(d,'audiooutput')&&d.deviceId===$('ears').value))
    throw Error('Connect a physical microphone and earbuds, then check devices again.');
}
$('scan').onclick=async()=>{
  if(active||checking||scanning)return;
  scanning=true;cable='';second=null;$('routing').checked=false;refresh();
  try{
    if(!media||!window.AudioContext||!AudioContext.prototype.setSinkId)throw Error('Open the private address in current desktop Chrome on Windows.');
    const permission=await media.getUserMedia({audio:true});
    const list=await media.enumerateDevices().finally(()=>permission.getTracks().forEach(t=>t.stop()));
    const previousMic=$('mic').value;
    choices('mic',list.filter(d=>physical(d,'audioinput')));
    if(previousMic!==$('mic').value)clearPitch();
    choices('ears',list.filter(d=>physical(d,'audiooutput')));
    cable=list.find(d=>explicit(d)&&cablePlayback(d))?.deviceId||'';
    checkDevices(list,false);
    second=findSecondCable(list);
    if(!second)$('source').value='tab';
    $('previewHint').textContent='Keep Meet muted. Preview sends up to 8 seconds of your speech to Gemini and plays only in headphones. Usage may cost money.';
    $('devices').textContent='CABLE Input → CABLE Output detected. Verify both physical devices below.';
    notice('Confirm the two checks to start.');
  }catch(e){
    cable='';$('devices').textContent=e.name==='NotAllowedError'?'Allow microphone access in Chrome and try again.':e.message;
    notice($('devices').textContent,true);
  }finally{scanning=false;refresh()}
};
function closeRoute(direction){
  const r=routes.get(direction);
  if(!r)return;
  routes.delete(direction);
  clearTimeout(r.timer);
  clearTimeout(r.previewTimer);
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
  if(previewing){
    $('previewHint').classList.toggle('error',error);
    $('previewHint').textContent=msg+(error?'':' No voice profile is stored. Another preview sends speech to Gemini.');
  }else $('routing').checked=$('consent').checked=false;
  previewing=false;
  active=false;started=false;generation++;showDetails(true);
  closeRoute('out');closeRoute('in');
  $('status').textContent=error?'Stopped':'Setup';
  $('mute').textContent='Mute my translation';
  refresh();notice(msg,error);
}
function fail(r,msg){
  if(routes.get(r.id)!==r)return;
  if(started&&r.id==='in'&&!useCable())return stopSharing(msg);
  stop((r.preview?'Preview. ':r.id==='out'?'You → Meet. ':'Meet → You. ')+msg+' Keep Meet muted.',true);
}
function stopSharing(reason=''){
  closeRoute('in');
  refresh();
  notice((reason?reason+' ':'')+'Tab sharing is off. You hear original replies. '+(routes.get('out')?.live?'Your translated mic is still live.':'Your mic is off.'),!!reason);
}
function playback(r,raw){
  if(!r.live||r.output.sinkId!==r.sink)return fail(r,'Playback device changed.');
  const pcm=new Int16Array(raw);
  if(!pcm.length)return;
  r.modelPitch?.push(pcm);
  const buffer=r.output.createBuffer(1,pcm.length,24000);
  const values=buffer.getChannelData(0);
  let peak=0;
  for(let i=0;i<values.length;i++){
    values[i]=pcm[i]/32768;
    peak=Math.max(peak,Math.abs(values[i]));
  }
  const sound=r.output.createBufferSource();
  sound.buffer=buffer;sound.playbackRate.value=r.rate;sound.connect(r.output.destination);
  const now=r.output.currentTime;
  // Leave room for packet jitter at the start of a phrase, then play continuously.
  const at=r.next>now+.005?r.next:now+.14;
  if(at-now>6)return fail(r,'Playback fell behind.');
  sound.start(at);r.next=at+buffer.duration/r.rate;
  r.heard=true;
  $(r.id+'Level').value=Math.min(1,peak*3);
  sound.onended=()=>{if(routes.get(r.id)===r&&r.output.currentTime>=r.next-.01)$(r.id+'Level').value=0};
}
function beginPreview(r){
  $('status').textContent=$('outState').textContent='Preview';
  const prompt=$('language').value==='en'?'Say a sentence in Gujarati or Hindi.':'Speak in a language other than the target language.';
  $('previewHint').textContent='Speak now for up to 8 seconds. '+prompt+' Only your headphones receive the translation.';
  notice('Preview only. Keep Meet muted.');
  r.previewTimer=setTimeout(()=>{
    if(routes.get('out')!==r)return;
    r.node.port.onmessage=null;
    r.stream.getTracks().forEach(t=>t.stop());
    if(r.socket.readyState===1)r.socket.send(JSON.stringify({endPreview:true}));
    $('outSource').value=0;
    $('previewHint').textContent='Microphone off. Listening for the end of the translation…';
    const finish=()=>{
      if(routes.get('out')!==r)return;
      const remaining=r.next-r.output.currentTime;
      if(remaining>0&&r.output.state==='running'){
        r.previewTimer=setTimeout(finish,remaining*1000+100);return;
      }
      if(r.heard&&r.modelPitch)comparePitch(r);
      stop(r.heard?'Preview finished. Live matching uses your voice as you speak.':'No translation received. Try speaking a full sentence in a different language.',!r.heard);
    };
    r.previewTimer=setTimeout(finish,5000);
  },8000);
}
function beginWhenReady(){
  const expected=previewing||$('incoming').value==='off'?1:2;
  if(!started&&routes.size!==expected)return;
  if([...routes.values()].some(r=>!r.ready))return;
  for(const r of routes.values()){
    if(r.live)continue;
    r.live=true;
    r.source.connect(r.node);
    if(r.preview)return beginPreview(r);
    $(r.id+'State').textContent='Live';
  }
  started=true;
  notice(routes.has('out')?'Translation is live. Confirm CABLE Output in Meet before unmuting. Stop here before leaving Meet.':'Incoming translation is live. Your microphone stays off.');
  refresh();
}
function connect(r){
  const out=r.id==='out';
  const ws=r.socket=new WebSocket('ws://'+location.host+'/translate');
  ws.binaryType='arraybuffer';
  ws.onopen=()=>{
    if(routes.get(r.id)!==r)return;
    ws.send(JSON.stringify(out?{...outgoingConfig(),preview:r.preview}:
      {token,direction:'in',consent:true,language:$('incoming').value,match:$('others').checked}));
  };
  ws.onclose=()=>fail(r,'Connection closed. Check the local launcher and Gemini access.');
  ws.onmessage=event=>{
    if(routes.get(r.id)!==r)return;
    try{
      if(typeof event.data!=='string')return playback(r,event.data);
      const msg=JSON.parse(event.data);
      if(msg.error){
        if(out&&msg.error.includes('Gemini'))accessResult('Translation failed. Use Check Gemini access to test this project without audio.',true);
        return fail(r,msg.error);
      }
      if(msg.ready){
        if(out)accessResult('Gemini accepted the outgoing translation settings.');
        r.ready=true;clearTimeout(r.timer);beginWhenReady();
      }
      if(msg.caption){
        const el=$(r.id+'Caption');
        el.textContent=(el.textContent+msg.caption).slice(-1000);el.scrollTop=el.scrollHeight;
      }
    }catch{fail(r,'Could not play translated audio.')}
  };
}
async function route(id,request){
  const outgoing=id==='out';
  const r={id,next:0,preview:previewing,sink:outgoing&&!previewing?cable:$('ears').value};
  r.rate=outgoing&&$('match').checked&&$('tune').checked?adjustment:1;
  if(r.preview&&r.rate===1){
    r.micPitch=pitchMeter(16000);
    r.modelPitch=pitchMeter(24000);
  }
  routes.set(id,r);
  $(id+'Caption').textContent='';$(id+'State').textContent='Starting';
  r.timer=setTimeout(()=>fail(r,'Setup timed out. Check permissions and API access.'),45000);
  const current=()=>routes.get(id)===r;
  try{
    const stream=await request;
    if(!current()){stream.getTracks().forEach(t=>t.stop());return}
    r.stream=stream;
    const audio=stream.getAudioTracks()[0];
    if(!audio)throw Error('Missing audio. Check your selected device or shared tab.');
    if(outgoing){
      if(audio.getSettings().deviceId!==$('mic').value)throw Error('The selected microphone could not be verified.');
      // Prefer cancellation that includes local Web Audio (preview and
      // translated replies). Keep normal cancellation on other devices.
      if(audio.getCapabilities?.().echoCancellation?.includes?.('all')){
        try{
          await audio.applyConstraints({...audio.getConstraints(),echoCancellation:{exact:'all'}});
        }catch{/* Unsupported combinations leave the original mic constraints in place. */}
        if(!current())return;
        if(audio.getSettings().deviceId!==$('mic').value)throw Error('The selected microphone changed.');
      }
    }else if(useCable()){
      if(!second||audio.getSettings().deviceId!==second.deviceId)throw Error('The return cable could not be verified.');
    }else{
      const video=stream.getVideoTracks()[0];
      if(video?.getSettings().displaySurface!=='browser')throw Error('Share a browser tab only. Screen and window capture are disabled.');
      video.enabled=false;
      if(audio.getSettings().suppressLocalAudioPlayback===false)throw Error('Local tab playback could not be suppressed. Use desktop Chrome.');
    }
    for(const track of stream.getTracks())track.onended=()=>{
      if(!current())return;
      if(!outgoing&&!useCable()&&started)return stopSharing();
      fail(r,'Audio device or shared tab disconnected.');
    };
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
      r.micPitch?.push(event.data);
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
  const quiet=$('quiet').checked;
  const audio={deviceId:{exact:$('mic').value},channelCount:1,echoCancellation:true,noiseSuppression:!quiet};
  if(quiet)audio.autoGainControl=false;
  return route('out',media.getUserMedia({audio,video:false}));
}
$('preview').onclick=()=>{
  if(previewing)return stop('Preview stopped.');
  if(active||$('preview').disabled)return;
  active=previewing=true;generation++;
  $('previewHint').classList.remove('error');
  refresh();$('status').textContent='Connecting';
  $('previewHint').textContent='Connecting to Gemini. Wait for “Speak now” before you start.';
  notice('Starting headphone preview. No meeting audio is being captured.');
  try{startMic()}catch(e){stop(e.message,true)}
};
function shareTab(){
  if(!media.getDisplayMedia)throw Error('Tab audio requires desktop Chrome.');
  route('in',media.getDisplayMedia({
    video:true,audio:{suppressLocalAudioPlayback:true},selfBrowserSurface:'exclude',
    surfaceSwitching:'exclude',systemAudio:'exclude',monitorTypeSurfaces:'exclude'
  }));
}
$('sharing').onclick=()=>{
  if(!started||useCable()||$('incoming').value==='off')return;
  if(routes.has('in'))return stopSharing();
  try{
    shareTab();refresh();
    notice('Choose your Meet tab with Share tab audio. Your outgoing microphone setting stays the same.');
  }catch(e){stopSharing(e.message)}
};
$('start').onclick=()=>{
  if(active||$('start').disabled)return;
  active=true;generation++;refresh();$('status').textContent='Connecting';
  notice('Keep Meet muted. Waiting for audio and Gemini…');
  try{
    if(useCable()){
      route('in',media.getUserMedia({audio:{deviceId:{exact:second.deviceId},
        echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false}));
    }else if($('incoming').value!=='off'){
      shareTab();
    }
    startMic();
  }catch(e){stop(e.message,true)}
};
$('mute').onclick=()=>{
  if(!started)return;
  if(routes.has('out')){
    closeRoute('out');refresh();
    notice('Your microphone is off. Incoming translation stays active if enabled.');
  }else{
    notice('Reconnecting your microphone…');
    startMic();refresh();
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
