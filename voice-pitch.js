// Compare the typical pitch of voiced frames, ignoring silence and irregular sound.
// Keep the analysis out of the live path. Each preview uses one fixed playback rate.
export function pitchMeter(rate){
  const step=rate/8000;
  if(!Number.isInteger(step))throw Error('Expected 16 or 24 kHz PCM');
  const frame=new Int16Array(rate/20);
  const x=new Float64Array(frame.length/step);
  const pitches=[];
  let offset=0;
  function analyze(){
    let sum=0,energy=0;
    for(let i=0;i<x.length;i++){
      let sample=0;
      for(let j=0;j<step;j++)sample+=frame[i*step+j];
      x[i]=sample/step;
      sum+=x[i];
    }
    for(let i=0;i<x.length;i++){
      x[i]-=sum/x.length;
      energy+=x[i]*x[i];
    }
    if(energy/x.length<200**2)return;
    // Normalized autocorrelation. Prefer the first strong peak over its multiples.
    const score=new Float64Array(120);
    let best=0;
    for(let lag=1;lag<score.length;lag++){
      let cross=0,power=0;
      for(let i=lag;i<x.length;i++){
        const a=x[i],b=x[i-lag];
        cross+=a*b;power+=a*a+b*b;
      }
      score[lag]=2*cross/power;
      if(lag>=22)best=Math.max(best,score[lag]);
    }
    for(let lag=22;lag<=114;lag++){
      const v=score[lag],left=score[lag-1],right=score[lag+1];
      if(v>=.72&&v>=best*.94&&v>left&&v>=right){
        pitches.push(8000/(lag+.5*(left-right)/(left-2*v+right)));
        break;
      }
    }
  }
  return {
    push(pcm){
      for(const sample of pcm){
        frame[offset++]=sample;
        if(offset===frame.length){analyze();offset=0}
      }
    },
    median(){
      if(pitches.length<12)return null;
      const sorted=pitches.slice().sort((a,b)=>a-b);
      const q=f=>sorted[Math.floor(f*sorted.length)];
      return q(.75)/q(.25)>1.5?null:q(.5);
    }
  };
}

export function pitchRate(mic,translated){
  if(!mic||!translated)return null;
  const ratio=mic/translated;
  // Don't act on possible octave errors, tiny differences or unreliable estimates.
  if(!Number.isFinite(ratio)||ratio<.7||ratio>1.43)return null;
  if(Math.abs(1-ratio)<.015)return 1;
  return Math.max(.96,Math.min(1.04,ratio));
}
