import inputModule from './pcm-input.worklet.js?url&no-inline'

const levelsPerSecond = 50
const maxQueueSeconds = 30

function deviceError(error: unknown) {
  switch ((error as { name?: string })?.name) {
    case 'NotAllowedError': return '请允许此网站使用麦克风，然后重新拨打。'
    case 'NotFoundError': return '没有找到可用的麦克风。'
    case 'NotReadableError': return '无法打开麦克风，请检查设备是否被占用。'
    case 'TimeoutError': return '等待麦克风超时，请确认权限后重新拨打。'
    default: return '无法启动通话音频，请检查浏览器和音频设备。'
  }
}

function release(stream?: MediaStream) {
  stream?.getTracks().forEach(track => track.stop())
}

/** One full-duplex call. Mono PCM16-LE. Capture stays at 16 kHz independently of playback. */
export class PhoneAudio {
  private context?: AudioContext
  private stream?: MediaStream
  private capture?: AudioWorkletNode
  private input?: MediaStreamAudioSourceNode
  private cancelOpen?: () => void
  private watchdog?: ReturnType<typeof setInterval>
  private muted = false
  private epoch = 0
  private end = 0
  private voiceEnd = 0
  private outputRate = 16_000
  private cold = true
  private sources = new Set<AudioBufferSourceNode>()
  private envelopes: { start: number; end: number; levels: Float32Array }[] = []

  constructor(
    private readonly onFrame: (chunk: ArrayBuffer) => void,
    private readonly onFailure: (message: string) => void,
    private readonly onInputChange?: () => void,
  ) {}

  // Call directly in the accept/dial handler. No sound device is touched
  // while the phone is ringing, and the browser never asks for video.
  async open(): Promise<void> {
    if (this.context) throw new Error('通话音频已打开。')
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined' ||
        typeof AudioWorkletNode === 'undefined') {
      throw new Error('请使用支持语音通话的浏览器，通过 HTTPS 或 localhost 访问。')
    }
    const ctx = this.context = new AudioContext({ latencyHint: 'interactive' })
    const cancelled = new DOMException('通话已结束', 'AbortError')
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      this.cancelOpen = () => reject(cancelled)
      timer = setTimeout(() => reject(new DOMException('', 'TimeoutError')), 30_000)
    })
    try {
      const awake = ctx.resume()
      const module = ctx.audioWorklet.addModule(inputModule)
      const access = navigator.mediaDevices.getUserMedia({
        video: false,
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      }).then(stream => {
        // The permissions prompt can outlive this dialog or even the next call.
        if (this.context !== ctx) return release(stream)
        this.stream = stream
        stream.getAudioTracks().forEach(track => { track.enabled = !this.muted })
      })
      await Promise.race([Promise.all([awake, module, access]), deadline])
      if (this.context !== ctx) throw cancelled
      const track = this.stream?.getAudioTracks()[0]
      if (!this.stream || !track || track.readyState === 'ended') throw new DOMException('', 'NotReadableError')
      track.onended = () => this.fail(ctx, '麦克风已断开。')
      track.onmute = track.onunmute = () => {
        if (this.context === ctx) this.onInputChange?.()
      }
      this.input = ctx.createMediaStreamSource(this.stream)
      const capture = this.capture = new AudioWorkletNode(ctx, 'tonks-phone-input', {
        channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
      })
      this.setMuted(this.muted)
      capture.onprocessorerror = () => this.fail(ctx, '通话录音中断，请重新拨打。')
      let lastFrame = performance.now()
      capture.port.onmessage = ({ data }: MessageEvent<{ pcm: ArrayBuffer; at: number; epoch: number }>) => {
        if (this.context !== ctx || ctx.currentTime - data.at > .4) return
        lastFrame = performance.now()
        // A packet captured before muting may already be on the message queue.
        if (this.muted || data.epoch !== this.epoch) new Uint8Array(data.pcm).fill(0)
        this.onFrame(data.pcm)
      }
      this.input.connect(capture)
      capture.connect(ctx.destination)
      this.watchdog = setInterval(() => {
        if (performance.now() - lastFrame > 5000) this.fail(ctx, '通话音频已停止，请重新拨打。')
      }, 1000)
    } catch (e) {
      if (this.context !== ctx) throw cancelled
      this.close()
      throw new Error(deviceError(e))
    } finally {
      clearTimeout(timer)
      if (this.context === ctx) this.cancelOpen = undefined
    }
  }

  private fail(ctx: AudioContext, message: string) {
    if (this.context !== ctx) return
    this.close()
    this.onFailure(message)
  }

  // System/device mute can keep producing valid zero PCM packets.
  get inputMuted() {
    return this.muted || this.stream?.getAudioTracks()[0]?.muted === true
  }

  setMuted(value: boolean) {
    this.muted = value
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !value })
    this.capture?.port.postMessage({ muted: value, epoch: ++this.epoch })
  }

  setOutputRate(rate: number) {
    if (rate !== 16_000 && rate !== 24_000) {
      if (this.context) this.fail(this.context, '暂时无法播放这种通话音频。')
      return
    }
    if (rate !== this.outputRate) this.interrupt()
    this.outputRate = rate
  }

  // True when this packet contains a voiced 20 ms window.
  play(data: ArrayBuffer): boolean {
    const ctx = this.context
    if (!ctx || !this.capture || !data.byteLength) return false
    const rate = this.outputRate
    const size = data.byteLength / 2
    if (!Number.isInteger(size) || size / rate + Math.max(0, this.end - ctx.currentTime) > maxQueueSeconds) {
      this.fail(ctx, '收到的语音异常，请重新拨打。')
      return false
    }
    const pcm = new DataView(data)
    const buffer = ctx.createBuffer(1, size, rate)
    const channel = buffer.getChannelData(0)
    // The model samples a 20 ms RMS envelope on the actual output clock.
    const step = rate / levelsPerSecond
    const levels = new Float32Array(Math.ceil(size / step))
    for (let i = 0; i < size; i++) {
      const sample = pcm.getInt16(i * 2, true) / 32768
      channel[i] = sample
      levels[i / step | 0] += sample * sample
    }
    let voicedWindows = 0
    for (let i = 0; i < levels.length; i++) {
      const rms = Math.sqrt(levels[i] / Math.min(step, size - i * step))
      levels[i] = Math.max(0, Math.min(1, (rms - .005) * 6))
      if (levels[i] > 0) voicedWindows = i + 1
    }
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.connect(ctx.destination)
    node.onended = () => { node.disconnect(); this.sources.delete(node) }
    // Schedule adjacent packets contiguously. Prime only at startup/underrun
    // so a network pause never seeks past the first syllable of the next line.
    const now = ctx.currentTime
    const start = this.end > now ? this.end : now + (this.cold ? .24 : .08)
    this.cold = false
    this.end = start + size / rate
    if (voicedWindows) this.voiceEnd = Math.min(this.end, start + voicedWindows / levelsPerSecond)
    this.sources.add(node)
    this.envelopes.push({ start, end: this.end, levels })
    this.prune(now - 1)
    node.start(start)
    return voicedWindows > 0
  }

  private prune(time: number) {
    while (this.envelopes.length && this.envelopes[0].end <= time) this.envelopes.shift()
  }

  private playbackTime() {
    const ctx = this.context
    if (!ctx) return 0
    return ctx.getOutputTimestamp?.().contextTime || ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0)
  }

  // A source's onended fires on the render thread. Bluetooth output can
  // still be playing the end of the sentence when that callback runs.
  get remainingMs() {
    return this.end > 0 ? Math.max(0, (this.end - this.playbackTime()) * 1000) : 0
  }

  // Legacy gateways continuously send zero PCM even after the last line.
  // Only the audible tail matters for their fallback expression timer.
  get voiceRemainingMs() {
    return this.voiceEnd > 0 ? Math.max(0, (this.voiceEnd - this.playbackTime()) * 1000) : 0
  }

  get isPlaying() {
    return this.remainingMs > 0
  }

  mouth() {
    if (!this.context || this.context.state !== 'running') return 0
    const time = this.playbackTime()
    this.prune(time)
    const chunk = this.envelopes[0]
    if (!chunk || time < chunk.start) return 0
    return chunk.levels[Math.floor((time - chunk.start) * levelsPerSecond)] ?? 0
  }

  interrupt() {
    for (const node of this.sources) {
      node.onended = null
      node.stop()
      node.disconnect()
    }
    this.sources.clear()
    this.envelopes.length = 0
    this.voiceEnd = this.end = 0
    this.cold = true
  }

  close() {
    const ctx = this.context
    this.context = undefined
    this.cancelOpen?.()
    this.cancelOpen = undefined
    clearInterval(this.watchdog)
    this.watchdog = undefined
    this.interrupt()
    if (this.capture) {
      this.capture.port.onmessage = null
      this.capture.port.close()
      this.capture.disconnect()
      this.capture = undefined
    }
    this.input?.disconnect()
    this.input = undefined
    const track = this.stream?.getAudioTracks()[0]
    if (track) track.onmute = track.onunmute = track.onended = null
    release(this.stream)
    this.stream = undefined
    this.outputRate = 16_000
    this.muted = false
    void ctx?.close().catch(() => {})
  }
}
