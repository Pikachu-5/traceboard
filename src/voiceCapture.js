// AudioWorklet, served as a local asset. Average fractional input windows so
// 44.1/48 kHz devices both produce exactly 32-ms frames of 16 kHz mono PCM.
class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunk=new Int16Array(512)
    this.offset=0
    this.phase=0
    this.sum=0
  }
  process(inputs) {
    for(const sample of inputs[0]?.[0] || []) {
      let left=16000
      while(left>0) {
        const used=Math.min(left,sampleRate-this.phase)
        this.sum+=sample*used
        this.phase+=used
        left-=used
        if(this.phase===sampleRate) {
          this.chunk[this.offset++]=Math.round(32767*Math.max(-1,Math.min(1,this.sum/sampleRate)))
          this.sum=0
          this.phase=0
          if(this.offset===512) {
            this.port.postMessage(this.chunk,[this.chunk.buffer])
            this.chunk=new Int16Array(512)
            this.offset=0
          }
        }
      }
    }
    // The output is deliberately silent. Never play mic input to the speaker.
    return true
  }
}
registerProcessor('traceboard-voice',VoiceCapture)
