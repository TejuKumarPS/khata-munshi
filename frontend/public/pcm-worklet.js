class PCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = [];
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) {
      this.buf.push(ch.slice(0));
      this.n += ch.length;
      if (this.n >= 4096) {
        const out = new Float32Array(this.n);
        let o = 0;
        for (const b of this.buf) {
          out.set(b, o);
          o += b.length;
        }
        this.port.postMessage(out);
        this.buf = [];
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("pcm-worklet", PCM);
