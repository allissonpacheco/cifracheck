/* Microphone-only capture. The main thread owns the analysis history. Never
   output the mic to the speaker; chunks are transferred instead of copied. */
class CifracheckTunerCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const settings = options.processorOptions || {};
    this.hopSize = Math.max(512, Math.min(8192, Math.round(settings.hopSize || 1024)));
    this.pending = new Float32Array(this.hopSize);
    this.pendingIndex = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    for (const output of outputs[0] || []) output.fill(0);
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this.pending[this.pendingIndex++] = Number.isFinite(input[i]) ? input[i] : 0;
      if (this.pendingIndex === this.hopSize) {
        const frame = this.pending;
        this.pending = new Float32Array(this.hopSize);
        this.pendingIndex = 0;
        this.port.postMessage(frame, [frame.buffer]);
      }
    }
    return true;
  }
}
registerProcessor("cifracheck-tuner-capture", CifracheckTunerCapture);
