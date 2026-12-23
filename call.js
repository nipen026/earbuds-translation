'use strict';
const $=id=>document.getElementById(id),visible=(id,v)=>$(id).hidden=!v;
const names={gu:'Gujarati',en:'English',hi:'Hindi'};
const say=(s,h,p)=>{$('state').textContent=s;$('headline').textContent=h;$('hint').textContent=p};
const token=location.hash.slice(1).trim(),valid=value=>/^[A-Za-z0-9_-]{32}$/.test(value);
let peerReady=false,opened=false,peerLang='',joiningTimer,watchdog,exiting=false;
let host=false,live=false,ready=false,talking=false,muted=false,busy=false,first=true,started=0;
let out,inp,stream,node,src,clock,rate=24000,next=0,epoch=0;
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
  $('join').textContent=host?'Start room & get invite':!peerReady?'Waiting for host':clash?'Choose another language':'Join call';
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
function closeAudio(){
  epoch++;ready=talking=busy=muted=false;
  clearInterval(clock);clearTimeout(joiningTimer);next=0;
  if(node){node.port.onmessage=null;node.disconnect()}
  stream?.getTracks().forEach(track=>track.stop());
  inp?.close().catch(()=>{});out?.close().catch(()=>{});
  stream=inp=out=src=node=null;
  $('agree').checked=$('match').checked=false;$('join').disabled=true;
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
$('join').onclick=async()=>{
 if(busy||$('join').disabled||!$('agree').checked||ws.readyState!==1)return;
 lastError=false;busy=true;const n=++epoch;
 $('join').disabled=true;visible('settings',false);visible('join',false);visible('end',true);visible('reset',false);
 say('Joining','Allow microphone access','Your mic will start sending only when both people are ready.');
 joiningTimer=setTimeout(()=>{if(n===epoch&&!ready)leave('Microphone setup timed out. Open the link in Chrome or Safari, allow the mic, then try again.')},30000);
 try{
   out=new AudioContext();inp=new AudioContext();
   await Promise.all([out.resume(),inp.resume(),inp.audioWorklet.addModule('/mic.js')]);
   if(n!==epoch)return;
   const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1},video:false});
   if(n!==epoch){s.getTracks().forEach(t=>t.stop());return}
   stream=s;s.getTracks()[0].onended=()=>{if(n===epoch)leave('Microphone disconnected.')};
   src=inp.createMediaStreamSource(stream);node=new AudioWorkletNode(inp,'capture');
   node.port.onmessage=e=>{
     if(!talking||muted||ws.readyState!==1)return;
     if(ws.bufferedAmount>64000)return leave('Network is too slow. Rejoin the call.');
     meter('mine',e.data);ws.send(e.data)
   };
   clearTimeout(joiningTimer);ready=true;wipe();$('clock').textContent='00:00';
   visible('mute',true);visible('reset',host);
   say('Joining','Connecting to the room','Keep the microphone enabled.');
   send({type:'join',consent:true,lang:$('lang').value,match:$('match').checked});
 }catch(e){if(n===epoch)leave('Allow the microphone in your browser and use current Chrome or Safari. '+e.name)}
};
function caption(id,s){
  const el=$(id);el.textContent=((el.textContent==='…'?'':el.textContent)+s).slice(-1600);el.scrollTop=el.scrollHeight
}
function receive(e){
  if(typeof e.data!=='string')return play(e.data);
  const m=JSON.parse(e.data);
  if(m.type==='room'){
    clearTimeout(watchdog);
    host=m.host;live=m.live;opened=m.opened;peerReady=m.peerReady;peerLang=m.peerLang;
    if(first){
      first=false;$('lang').value=host?'gu':peerLang==='en'?'gu':'en';
      $('mode').textContent=live?'LIVE TRANSLATION':'AUDIO CHECK';
      $('privacy').textContent=live?'Microphone audio travels via the host to Google Gemini for translation. Your partner hears translated speech. Cloud usage may cost money. Use non-sensitive speech.':'No translation. Your partner hears your original voice through the host. This mode does not use Gemini.';
      $('end').textContent=host?'End call':'Leave call';
      visible('voice',live);visible('buttons',true);visible('settings',true);
    }
    $('my').textContent=muted?'Muted':names[$('lang').value];
    $('their').textContent=m.peerReady?names[m.peerLang]:m.opened?'Link opened':m.peer?'Not joined':'Waiting';
    visible('invite',!!m.invite);
    if(m.invite){
      $('url').value=m.invite;
      $('info').textContent=m.remote?'Share this private guest link only.':'Local test only. Open in a second tab on this computer.';
    }
    if(!lastError)guide();else refreshJoin();
  }
  if(m.type==='blocked'){closeAudio();say('Not joined','Try joining again',m.reason)}
  if(m.type==='connecting'&&ready)say('Both joined','Connecting translation','Please wait until the call is live before speaking.');
  if(m.type==='talk'&&ready&&!talking){
    rate=m.rate;talking=true;started=Date.now();visible('captions',live);
    say('Connected',live?'Speak naturally':'Audio check in progress',live?'Translation is playing on the other device. Pause naturally between ideas. No button presses needed.':'Your original voice goes directly to the other person.');
    src.connect(node);node.connect(inp.destination);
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
