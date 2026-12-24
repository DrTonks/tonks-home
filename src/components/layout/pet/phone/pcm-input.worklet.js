// The device runs at its native rate. Filter before decimation so e.g. a
// 12 kHz component on a 48 kHz microphone cannot fold into the speech band.
const rate = 16000
const frame = 640
const taps = 48
const phases = 32
const cutoff = Math.min(.49, 7000 / sampleRate)
const kernel = Array.from({ length: phases }, (_, phase) => {
  const weights = new Float32Array(taps)
  let total = 0
  for (let i = 0; i < taps; i++) {
    const x = Math.PI * (i - (taps - 1) / 2 - phase / phases)
    const hann = .5 - .5 * Math.cos(2 * Math.PI * i / (taps - 1))
    weights[i] = hann * (x ? Math.sin(2 * cutoff * x) / x : 2 * cutoff)
    total += weights[i]
  }
  return weights.map(value => value / total)
})

class PhoneInput extends AudioWorkletProcessor {
  history = new Float32Array(taps)
  head = 0
  phase = 0
  index = 0
  block = new DataView(new ArrayBuffer(frame * 2))
  epoch = 0
  muted = false

  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      this.epoch = data.epoch
      this.muted = data.muted
      // Forget any partial speech immediately, without changing packet cadence.
      this.history.fill(0)
      new Uint8Array(this.block.buffer).fill(0)
    }
  }

  process(inputs, outputs) {
    // Leave output zeroed to avoid routing the microphone back to the speakers.
    const input = inputs[0][0]
    for (let i = 0; i < outputs[0][0].length; i++) {
      this.history[this.head] = !this.muted && input ? input[i] : 0
      if (++this.head === taps) this.head = 0
      this.phase += rate
      while (this.phase >= sampleRate) {
        this.phase -= sampleRate
        let sample = 0
        if (!this.muted) {
          const weights = kernel[Math.floor(this.phase * phases / rate)]
          let j = this.head
          for (let k = 0; k < taps; k++) {
            if (!j) j = taps
            sample += this.history[--j] * weights[k]
          }
        }
        this.block.setInt16(2 * this.index++, Math.max(-32768, Math.min(32767, Math.round(sample * 32768))), true)
        if (this.index === frame) {
          const pcm = this.block.buffer
          this.port.postMessage({ pcm, epoch: this.epoch, at: currentTime }, [pcm])
          this.index = 0
          this.block = new DataView(new ArrayBuffer(frame * 2))
        }
      }
    }
    return true
  }
}

registerProcessor('tonks-phone-input', PhoneInput)
