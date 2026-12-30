class CifracheckTunerCapture extends AudioWorkletProcessor {
  constructor(options) { super(); const settings=options.processorOptions||{}; this.frameSize=Math.max(4096,settings.frameSize||4096); this.hopSize=Math.max(1024,settings.hopSize||1024); this.ring=new Float32Array(this.frameSize); this.pending=new Float32Array(this.hopSize); this.writeIndex=0; this.pendingIndex=0; }
  process(inputs,outputs) { const input=inputs[0]&&inputs[0][0], output=outputs[0]&&outputs[0][0]; if(output)output.fill(0); if(input)for(let i=0;i<input.length;i++){const sample=input[i];this.ring[this.writeIndex]=sample;this.writeIndex=(this.writeIndex+1)%this.frameSize;this.pending[this.pendingIndex++]=sample;if(this.pendingIndex===this.hopSize){const frame=this.pending;this.pending=new Float32Array(this.hopSize);this.pendingIndex=0;this.port.postMessage(frame,[frame.buffer]);}} return true; }
}
registerProcessor("cifracheck-tuner-capture",CifracheckTunerCapture);
