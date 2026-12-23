// Native input rate avoids forcing a 16 kHz device stream on mobile browsers.
// Integrate across each output interval, including fractional input samples at 44.1 kHz.
class Capture extends AudioWorkletProcessor {
  constructor(){
    super();
    this.frame=new Int16Array(1600);
    this.i=this.sum=this.phase=0;
  }
  process(inputs){
    const samples=inputs[0][0];
    if(!samples)return true;
    for(const value of samples){
      let left=16000;
      while(left>0){
        const width=Math.min(left,sampleRate-this.phase);
        this.sum+=value*width;
        this.phase+=width;
        left-=width;
        if(this.phase===sampleRate){
          const x=Math.min(1,Math.max(-1,this.sum/sampleRate));
          this.frame[this.i++]=Math.round(x*32767);
          this.sum=this.phase=0;
          if(this.i===1600){this.port.postMessage(this.frame);this.i=0}
        }
      }
    }
    return true;
  }
}
registerProcessor('capture',Capture);
