'use strict';
const $=id=>document.getElementById(id),visible=(id,v)=>$(id).hidden=!v;
const names={gu:'Gujarati',en:'English',hi:'Hindi'};
const say=(s,h,p)=>{$('state').textContent=s;$('headline').textContent=h;$('hint').textContent=p};
const token=location.hash.slice(1).trim(),valid=value=>/^[A-Za-z0-9_-]{32}$/.test(value);
let peerReady=false,opened=false,peerLang='',joiningTimer,watchdog,exiting=false;
let host=false,live=false,ready=false,talking=false,muted=false,busy=false,first=true,started=0;
let out,stream,node,src,clock,rate=24000,next=0,epoch=0;
let listening=false,paused=false;
function problem(title,detail){
  $('problemTitle').textContent=title;$('detail').textContent=detail;
  visible('problem',true);
  visible('retryTranslation',paused&&host);
  visible('switchListen',paused&&!host&&!listening);
}
let ws;
const send=msg=>{if(ws.readyState===1)ws.send(JSON.stringify(msg))};
function recover(title,why){
  closeAudio();for(const id of ['settings','buttons','invite'])visible(id,false);
  visible('recovery',true);visible('restore',!host);visible('retry',valid(token));
  $('reason').textContent=why;$('mode').textContent='OFFLINE';
  say('Disconnected',title,'Use the latest invitation. Open it directly in Chrome or Safari.');
}
$('retry').onclick=()=>location.reload();
$('restore').onsubmit=e=>{
  e.preventDefault();
  const code=$('code').value.trim().split('#').pop().trim();
  if(!valid(code)){$('reason').textContent='Paste the full guest link including the part after #.';return}
  location.hash=code;location.reload();
};
function refreshJoin(){
  const clash=!host&&live&&peerReady&&peerLang===$('lang').value;
  $('join').disabled=busy||!$('agree').checked||(!host&&!peerReady)||clash;
  $('listen').disabled=$('join').disabled;
  visible('listen',!host&&!busy);visible('listenNote',!host&&!busy);
  $('join').textContent=host?'Start room & get invite':!peerReady?'Waiting for host':clash?'Choose another language':!$('problem').hidden?'Retry microphone':'Join call';
}
function guide(){
  refreshJoin();
  if(talking||(busy&&!ready))return;
  if(ready){
    if(peerReady)return;
    if(!host)return say('Waiting','Waiting for host','Keep this page open. The host needs to rejoin.');
    if(opened)return say('Room ready','Your partner opened the link','They need to choose a language, agree, tap Join call and allow the microphone.');
    return say('Room ready','Send your guest link','Click Copy invite and send it privately. Keep this page and the terminal open.');
  }
  if(host)return say('Host','Start your room first','Choose what you want to hear, agree and start the room. Your guest link appears after the microphone is ready.');
  if(!peerReady)return say('Guest','Waiting for host','The host needs to start the room. Leave this page open.');
  if(live&&peerLang===$('lang').value)return say('Guest','Choose another language','The host is listening in '+names[peerLang]+'. Select a different language to join.');
  say('Host ready','Join your partner','Choose what you want to hear, check the consent box and tap Join call. Allow microphone access when asked.');
}
const wipe=()=>{$('source').textContent=$('incoming').textContent='…'};
$('clear').onclick=wipe;
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('url').value);$('copy').textContent='Copied';setTimeout(()=>$('copy').textContent='Copy invite',1800)}
  catch{$('url').select();$('info').textContent='Copy the selected guest link manually.'}
};
$('reset').onclick=()=>send({type:'reset'});
$('agree').onchange=refreshJoin;
$('lang').onchange=()=>{$('my').textContent=names[$('lang').value];guide()};
function stopMic(){
  if(node){
    if(node.port)node.port.onmessage=null;
    else node.onaudioprocess=null;
    node.disconnect();
  }
  src?.disconnect();
  stream?.getTracks().forEach(track=>track.stop());
  stream=src=node=null;
}
function closeAudio(keepSettings=false){
  epoch++;ready=talking=busy=muted=paused=listening=false;
  clearInterval(clock);clearTimeout(joiningTimer);next=0;
  stopMic();out?.close().catch(()=>{});out=null;
  visible('problem',false);
  if(!keepSettings)$('agree').checked=$('match').checked=false;
  $('join').disabled=true;
  $('mute').textContent='Mute';$('remote').value=$('mine').value=0;
  visible('mute',false);visible('end',false);visible('settings',true);visible('join',true);
  visible('reset',true);visible('captions',false);wipe();refreshJoin();
}
function leave(msg){
  const active=ready;
  closeAudio();
  if(active)send({type:'leave'});
  say('Stopped','Microphone off',msg||'The call has ended.');
}
$('end').onclick=()=>leave();
$('mute').onclick=()=>{
  muted=!muted;stream?.getAudioTracks().forEach(t=>t.enabled=!muted);
  $('mute').textContent=muted?'Unmute':'Mute';$('mine').value=0;
  $('my').textContent=muted?'Muted':names[$('lang').value];
  send({type:'mute',muted});
};
function meter(id,a){let peak=0;for(let i=0;i<a.length;i+=4)peak=Math.max(peak,Math.abs(a[i]));$(id).value=Math.min(1,peak/10500)}
function play(raw){
  if(!talking||!out)return;
  const pcm=new Int16Array(raw);if(!pcm.length)return;
  meter('remote',pcm);
  const b=out.createBuffer(1,pcm.length,rate),samples=b.getChannelData(0);
  for(let i=0;i<pcm.length;i++)samples[i]=pcm[i]/32768;
  const sound=out.createBufferSource();sound.buffer=b;sound.connect(out.destination);
  const at=Math.max(next,out.currentTime+.055);
  if(at-out.currentTime>8)return leave('Playback fell behind. Please rejoin on a better connection.');
  sound.start(at);next=at+b.duration;
}
function capture(frame){
  if(!talking||muted||listening||ws.readyState!==1)return;
  if(ws.bufferedAmount>64000)return leave('Network is too slow. Rejoin the call.');
  meter('mine',frame);ws.send(frame);
}
async function inputNode(context){
  if(context.audioWorklet){
    try{
      await context.audioWorklet.addModule('/mic.js');
      const worklet=new AudioWorkletNode(context,'capture');
      worklet.port.onmessage=e=>capture(e.data);
      return worklet;
    }catch(error){if(!context.createScriptProcessor)throw error}
  }
  // Some desktop browsers allow microphone capture but block worklet modules.
  const fallback=context.createScriptProcessor(2048,1,1);
  const frames=new PcmFrames(context.sampleRate,capture);
  fallback.onaudioprocess=e=>frames.push(e.inputBuffer.getChannelData(0));
  return fallback;
}
function setupFailed(stage,error){
  closeAudio(true);
  const help={
    NotAllowedError:'Allow the microphone in the site permissions next to the address bar and in your system settings.',
    NotFoundError:'No microphone was found. Connect one and check your system input device.',
    NotReadableError:'The microphone is busy or unavailable. Close other apps using it and check your input device.',
    SecurityError:'Microphone access is blocked. Open the full HTTPS link in a regular browser window.',
    TimeoutError:'Permission took too long. Check for a hidden permission prompt.'
  };
  const detail=stage==='Microphone'&&help[error.name]||'Check your audio devices and try a current Chrome or Edge browser.';
  say('Still in room',stage+' unavailable','Your settings are saved. You can retry here.');
  problem(stage+' setup failed',detail+' ('+error.name+')'+(!host&&stage!=='Playback'?' Or choose Listen only below.':''));
  refreshJoin();
}
$('join').onclick=()=>join(false);
$('listen').onclick=()=>join(true);
async function join(withoutMic){
 if(busy||$('join').disabled||!$('agree').checked||ws.readyState!==1)return;
 lastError=false;busy=true;const n=++epoch;
 visible('problem',false);visible('listen',false);visible('listenNote',false);
 $('join').disabled=true;visible('settings',false);visible('join',false);visible('end',true);visible('reset',false);
 say('Joining',withoutMic?'Starting playback':'Allow microphone access',withoutMic?'Your microphone stays off.':'Your mic will start sending only when both people are ready.');
 let stage='Playback';
 joiningTimer=setTimeout(()=>{if(n===epoch&&!ready)setupFailed(stage,{name:'TimeoutError'})},30000);
 try{
   out=new AudioContext();
   const playback=out.resume();
   if(!withoutMic){
     stage='Microphone';
     const acquire=async()=>{
       if(!navigator.mediaDevices?.getUserMedia)throw new DOMException('Blocked','SecurityError');
       const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1},video:false});
       if(n!==epoch){s.getTracks().forEach(t=>t.stop());return}
       stream=s;s.getTracks()[0].onended=()=>{if(n===epoch)leave('Microphone disconnected.')};
     };
     await Promise.all([playback,acquire()]);
     if(n!==epoch)return;
     stage='Audio capture';
     src=out.createMediaStreamSource(stream);
     const processor=await inputNode(out);
     if(n!==epoch){processor.disconnect();return}
     node=processor;
   }else await playback;
   if(n!==epoch)return;
   clearTimeout(joiningTimer);ready=true;wipe();$('clock').textContent='00:00';
   visible('mute',!withoutMic);visible('reset',host);
   say('Joining','Connecting to the room','Keep this tab open.');
   send({type:'join',consent:true,lang:$('lang').value,match:$('match').checked,listenOnly:withoutMic});
 }catch(e){if(n===epoch)setupFailed(stage,e)}
}
$('retryTranslation').onclick=()=>{if(paused&&host)send({type:'retryTranslation'})};
$('switchListen').onclick=()=>{if(paused&&!host)send({type:'listenOnly'})};
function caption(id,s){
  const el=$(id);el.textContent=((el.textContent==='…'?'':el.textContent)+s).slice(-1600);el.scrollTop=el.scrollHeight
}
function receive(e){
  if(typeof e.data!=='string')return play(e.data);
  const m=JSON.parse(e.data);
  if(m.type==='room'){
    clearTimeout(watchdog);
    host=m.host;live=m.live;opened=m.opened;peerReady=m.peerReady;peerLang=m.peerLang;
    listening=!host&&m.listening;
    if(first){
      first=false;$('lang').value=host?'gu':peerLang==='en'?'gu':'en';
      $('mode').textContent=live?'LIVE TRANSLATION':'AUDIO CHECK';
      $('privacy').textContent=live?'Microphone audio travels via the host to Google Gemini for translation. Your partner hears translated speech. Cloud usage may cost money. Use non-sensitive speech.':'No translation. Your partner hears your original voice through the host. This mode does not use Gemini.';
      $('end').textContent=host?'End call':'Leave call';
      visible('voice',live);visible('buttons',true);visible('settings',true);
    }
    $('my').textContent=listening?'Listen only':muted?'Muted':names[$('lang').value];
    $('their').textContent=host&&m.listening?'Listening only':m.peerReady?names[m.peerLang]:m.opened?'Link opened':m.peer?'Not joined':'Waiting';
    visible('invite',!!m.invite);
    if(m.invite){
      $('url').value=m.invite;
      $('info').textContent=m.remote?'Share this private guest link only.':'Local test only. Open in a second tab on this computer.';
    }
    if(!lastError)guide();else refreshJoin();
  }
  if(m.type==='blocked'){closeAudio(true);say('Not joined','Try joining again',m.reason)}
  if(m.type==='connecting'&&ready){
    paused=false;visible('problem',false);
    say('Both joined','Connecting translation','Please wait until the call is live before speaking.');
  }
  if(m.type==='paused'&&ready){
    paused=true;talking=false;clearInterval(clock);
    src?.disconnect();node?.disconnect();
    $('mine').value=$('remote').value=0;
    say('Both joined','Translation paused','No new microphone audio is being sent. Your room stays open for two minutes.');
    problem('Translation unavailable',m.reason+(host?' Retry here when ready.':' The host can retry without a new link.'));
  }
  if(m.type==='listenerReady'){
    if(listening){stopMic();visible('mute',false)}
    problem('Guest is listening only',host?'Retry translation with one Gemini session.':'Your microphone is off. The host can retry now.');
  }
  if(m.type==='talk'&&ready&&!talking){
    rate=m.rate;talking=true;started=Date.now();visible('captions',live);
    say('Connected',live?'Speak naturally':'Audio check in progress',live?'Translation is playing on the other device. Pause naturally between ideas. No button presses needed.':'Your original voice goes directly to the other person.');
    if(listening)$('hint').textContent='Listen only is active. Your microphone is off.';
    else{src.connect(node);node.connect(out.destination)}
    clock=setInterval(()=>{
      const s=Math.floor((Date.now()-started)/1000);
      $('clock').textContent=[Math.floor(s/60),s%60].map(x=>String(x).padStart(2,'0')).join(':');
      $('remote').value*=.72
    },1000);
  }
  if(m.type==='muted')$('their').textContent=m.muted?'Muted':'Speaking enabled';
  if(m.type==='source'&&talking)caption('source',m.text);
  if(m.type==='translation'&&talking)caption('incoming',m.text);
  if(m.type==='stopped'){lastError=true;closeAudio();say('Stopped','Microphone off',m.reason)}
};
let lastError=false;

function connect(attempt=0){
 if(exiting)return;
 if(!valid(token))return recover('Incomplete invitation','The part after # is missing or incomplete. Paste the full guest link below.');
 ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/call');
 ws.binaryType='arraybuffer';
 watchdog=setTimeout(()=>ws.close(),10000);
 ws.onopen=()=>send({token});ws.onmessage=receive;
 ws.onclose=e=>{
   clearTimeout(watchdog);
   if(exiting)return;
   if(first&&attempt<3&&(e.code!==1008||e.reason==='Seat already in use')){
     say('Connecting','Retrying the room','Checking the connection to the host…');
     setTimeout(()=>connect(attempt+1),600*2**attempt);return
   }
   recover('Call closed',e.code===1008?(e.reason==='Seat already in use'?'This seat is already in use. Close the other tab before retrying.':'Invite expired or replaced. Ask the host for a new link.'):host?'Check the terminal, then retry.':'Check the host is online and the network allows WebSockets. Ask the host for a fresh link if you already joined.');
 };
}
window.onpagehide=()=>{exiting=true;closeAudio();ws?.close()};
window.onpageshow=e=>{if(e.persisted)location.reload()};
connect();
