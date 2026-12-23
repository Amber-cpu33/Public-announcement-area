// pcm-worklet.js — AudioWorkletProcessor：48kHz float32 → 16kHz int16（linear16）。
// AudioContext 固定以 48000 建立（offscreen.js），因此可用整數 3:1 平均降採樣，免插值。
// 每滿 2048 樣本（128ms @16k）postMessage 一包，offscreen 直送 STT WebSocket。

const DECIMATE = 3; // 48000 / 16000
const CHUNK = 2048;

class LtPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Int16Array(CHUNK);
    this._n = 0;
    this._acc = 0;
    this._accN = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this._acc += ch[i];
      if (++this._accN === DECIMATE) {
        let s = this._acc / DECIMATE;
        this._acc = 0;
        this._accN = 0;
        s = Math.max(-1, Math.min(1, s));
        this._buf[this._n++] = (s * 0x7fff) | 0;
        if (this._n === CHUNK) {
          const out = this._buf.buffer.slice(0);
          this.port.postMessage(out, [out]);
          this._n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('lt-pcm', LtPcmProcessor);
