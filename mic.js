// Native input rate avoids forcing a 16 kHz device stream on mobile browsers.
// Integrate across each output interval, including fractional input samples at 44.1 kHz.
class PcmFrames {
  constructor(sampleRate,emit){
    this.rate=sampleRate;
    this.emit=emit;
    this.frame=new Int16Array(1600);
    this.i=this.sum=this.phase=0;
  }
  push(samples){
    const sampleRate=this.rate;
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
          if(this.i===1600){this.emit(this.frame);this.i=0}
        }
      }
    }
  }
}
if(typeof registerProcessor==='function'){
  class Capture extends AudioWorkletProcessor {
    constructor(){
      super();
      this.frames=new PcmFrames(sampleRate,frame=>this.port.postMessage(frame));
    }
    process(inputs){
      if(inputs[0]?.[0])this.frames.push(inputs[0][0]);
      return true;
    }
  }
  registerProcessor('capture',Capture);
}
