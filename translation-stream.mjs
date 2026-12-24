// Each model socket has its own input and output state. The input is 16 kHz
// mono PCM16 in 100 ms frames. Keep forwarding even the softest speech.
export function phraseInput(socket){
  let speaking=false,quiet=0;
  return frame=>{
    socket.send(JSON.stringify({realtimeInput:{audio:{
      data:frame.toString('base64'),mimeType:'audio/pcm;rate=16000'
    }}}));
    let energy=0;
    for(let i=0;i<frame.length;i+=2)energy+=frame.readInt16LE(i)**2;
    const rms=Math.sqrt(energy/(frame.length/2));
    if(rms>=180)speaking=true;
    quiet=speaking&&rms<85?quiet+1:0;
    if(quiet===6){
      // Flush a trailing phrase once, then keep the stream alive with the
      // normal input frames. A short hesitation isn't a sentence boundary.
      speaking=false;
      socket.send(JSON.stringify({realtimeInput:{audioStreamEnd:true}}));
    }
  };
}

const bytesPerMs=48; // Model output is 24 kHz mono PCM16.
const anchor=40*bytesPerMs,historyLimit=2500*bytesPerMs;

function replayLength(history,pcm){
  if(history.length<anchor||pcm.length<anchor)return 0;
  const start=pcm.subarray(0,anchor);
  // Silence and periodic waveforms are poor evidence for a replay.
  if(start.indexOf(start.subarray(0,anchor/2),2)!==-1)return 0;
  let changes=0;
  for(let i=2;i<anchor;i+=2)if(start.readInt16LE(i)!==start.readInt16LE(i-2))changes++;
  if(changes<80)return 0;
  const at=history.indexOf(start);
  if(at<0||at%2)return 0;
  const size=Math.min(history.length-at,pcm.length);
  // Accept only an exact replay of a packet or a byte-identical overlap
  // ending at the playback frontier. Never infer audio timing from words.
  return history.subarray(at,at+size).equals(pcm.subarray(0,size))?size:0;
}

export function translationOutput(){
  let recent=Buffer.alloc(0),text='',last=-Infinity;
  function reset(){recent=Buffer.alloc(0);text=''}
  return (content,now=performance.now())=>{
    if(content.interrupted||now-last>2500)reset();
    const audio=[];
    let replay=false;
    for(const part of content.modelTurn?.parts||[]){
      const data=part.inlineData;
      if(!data?.data||!/^audio\/pcm(?:;|$)/i.test(data.mimeType))continue;
      const pcm=Buffer.from(data.data,'base64');
      const skip=replayLength(recent,pcm);
      if(skip)replay=true;
      const fresh=pcm.subarray(skip);
      if(!fresh.length)continue;
      audio.push(fresh);
      recent=Buffer.concat([recent,fresh.subarray(-historyLimit)]).subarray(-historyLimit);
    }
    let caption=content.outputTranscription?.text||'';
    // Most transcripts are deltas. Some updates extend the whole phrase.
    // Retain intentional repetitions and ordinary tokens with leading space.
    if(text.length>=3&&caption.startsWith(text)){
      const rest=caption.slice(text.length);
      if((replay&&!audio.length&&!rest)||(/^[\s\p{P}]/u.test(rest)&&(!/^\s/.test(text)||replay)))caption=rest;
    }
    if(audio.length||caption)last=now;
    text=(text+caption).slice(-1000);
    if(content.turnComplete)reset();
    return {audio,caption};
  };
}
