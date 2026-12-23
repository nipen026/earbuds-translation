import {WebSocketServer} from 'ws';
import {spawn,execFile} from 'node:child_process';
import {callServer} from './room.mjs';
import {meetServer} from './meet.mjs';
const meet=process.argv.includes('--meet');
const local=process.argv.includes('--local'),test=process.argv.includes('--audio-check');
const key=test?'':(process.env.GEMINI_API_KEY||'').trim();
delete process.env.GEMINI_API_KEY;
if(meet&&!key){console.error('Meet needs a Gemini key. Original microphone passthrough is disabled.');process.exit(1)}
if(!key&&!test){console.error('No API key supplied. Use AudioCheck.cmd to test the call without translation.');process.exit(1)}
const room=meet?meetServer({key}):callServer(WebSocketServer,{key});
let tunnel;
room.server.listen(0,'127.0.0.1',()=>{
 const url=room.hostUrl();
 if(meet){
   console.log('Open this private local page in Chrome. Keep Meet muted until CABLE Output is selected.\n'+url+'\nPress Ctrl+C to stop.');
   if(process.platform==='win32')execFile('explorer.exe',[url],()=>{});
   return;
 }
 const launch=()=>{
   console.log('\nHOST ONLY - Open in Chrome. Never send this URL to the guest.\n'+url+'\nUse Copy invite inside the page. Press Ctrl+C here to stop the host.\n');
   if(process.platform==='win32')execFile('explorer.exe',[url],()=>{});
 };
 if(local)return launch();
 console.log('Starting a temporary Cloudflare tunnel for one guest...');
 tunnel=spawn('cloudflared',['tunnel','--url',new URL(url).origin],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 const fail=()=>{console.error('Tunnel unavailable. Check cloudflared installation and network. See README.md.');tunnel?.kill();process.exit(1)};
 const timeout=setTimeout(fail,60000);
 let found=false,log='';
 function scan(chunk){
   if(found)return;
   log=(log+chunk.toString()).slice(-6000);
   const origin=log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i)?.[0];
   if(origin){found=true;clearTimeout(timeout);room.setOrigin(origin);launch()}
 }
 tunnel.stdout.on('data',scan);tunnel.stderr.on('data',scan);
 tunnel.on('error',fail);tunnel.on('exit',fail)
});
process.on('exit',()=>tunnel?.kill());
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{room.terminate();process.exit(0)});
