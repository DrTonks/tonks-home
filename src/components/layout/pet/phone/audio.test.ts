import { afterEach, expect, it, vi } from 'vitest'
import { runInNewContext } from 'node:vm'
import worklet from './pcm-input.worklet.js?raw'
import { PhoneAudio } from './audio'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each([44100, 48000, 96000])('converts %i Hz into little-endian 40 ms frames without microphone feedback', sampleRate => {
  const postMessage = vi.fn()
  const port = { postMessage, onmessage: vi.fn() }
  class Processor { port = port }
  let process!: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean
  runInNewContext(worklet, {
    sampleRate, currentTime: 0,
    AudioWorkletProcessor: Processor,
    registerProcessor: (name: string, Worklet: new() => { process: typeof process }) => {
      expect(name).toBe('tonks-phone-input')
      const processor = new Worklet()
      process = processor.process.bind(processor)
    },
  })
  const output = new Float32Array(128)
  const block = new Float32Array(128).fill(.25)
  function feed() {
    for (let i = 0; i < sampleRate * .2; i += block.length) process([[block]], [[output]])
  }
  feed()
  expect(postMessage).toHaveBeenCalledTimes(5)
  const first = postMessage.mock.calls[0][0].pcm
  expect(first.byteLength).toBe(1280)
  expect(new DataView(first).getInt16(640, true)).toBeCloseTo(8192, -1)
  expect(output.every(value => !value)).toBe(true)
  port.onmessage({ data: { epoch: 1, muted: true } })
  feed()
  expect(postMessage).toHaveBeenCalledTimes(10)
  for (const [{ pcm, epoch }] of postMessage.mock.calls.slice(5)) {
    expect(epoch).toBe(1)
    expect(new Uint8Array(pcm).every(value => !value)).toBe(true)
  }
})

function microphone() {
  const track = {
    enabled: true, muted: false, stop: vi.fn(), readyState: 'live',
    onended: vi.fn(), onmute: vi.fn(), onunmute: vi.fn(),
  }
  return { track, getTracks: () => [track], getAudioTracks: () => [track] }
}

function setup() {
  vi.useFakeTimers()
  const mic = microphone()
  const getUserMedia = vi.fn().mockResolvedValue(mic)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() })
  const sources: ReturnType<typeof node>[] = []
  const port = { close: vi.fn(), onmessage: vi.fn(), postMessage: vi.fn() }
  vi.stubGlobal('AudioWorkletNode', class { port = port; connect = vi.fn(); disconnect = vi.fn() })
  let ctx!: Device
  class Device {
    state = 'running'
    currentTime = 0
    audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) }
    resume = vi.fn().mockResolvedValue(undefined)
    close = vi.fn().mockResolvedValue(undefined)
    createMediaStreamSource = node
    createBuffer = (_: number, size: number) => ({ getChannelData: () => new Float32Array(size) })
    createBufferSource() { const source = node(); sources.push(source); return source }
  }
  vi.stubGlobal('AudioContext', class { constructor() { return ctx = new Device() } })
  const frame = vi.fn()
  const fail = vi.fn()
  const inputChange = vi.fn()
  const audio = new PhoneAudio(frame, fail, inputChange)
  return { audio, inputChange, frame, fail, getUserMedia, device: () => ctx, mic, port, sources }
}

it('asks only on open, has no camera access, drops stale input, and mutes queued frames', async () => {
  const { audio, frame, fail, getUserMedia, mic, port, device } = setup()
  expect(getUserMedia).not.toHaveBeenCalled()
  await audio.open()
  expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: false }))
  const receive = () => port.onmessage({ data: { epoch: 1, at: 0, pcm: new Uint8Array([1, 2]).buffer } })
  receive()
  expect([...new Uint8Array(frame.mock.calls[0][0])]).toEqual([1, 2])
  audio.setMuted(true)
  expect(mic.track.enabled).toBe(false)
  receive()
  audio.setMuted(false)
  receive()
  for (const [chunk] of frame.mock.calls.slice(1)) expect([...new Uint8Array(chunk)]).toEqual([0, 0])
  device().currentTime = .9
  receive()
  expect(frame).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(6100)
  expect(fail).toHaveBeenCalledOnce()
  expect(mic.track.stop).toHaveBeenCalledOnce()
  expect(port.close).toHaveBeenCalledOnce()
  expect(device().close).toHaveBeenCalledOnce()
  audio.close()
  expect(mic.track.stop).toHaveBeenCalledOnce()
})

it.each([16_000, 24_000])('plays %i Hz on the output clock and re-primes after interruption', async rate => {
  const { audio, sources, device, fail } = setup()
  await audio.open()
  audio.setOutputRate(rate)
  const frame = new Int16Array(rate * .04)
  frame.fill(-10000, 0, frame.length / 2)
  audio.play(frame.buffer)
  audio.play(frame.buffer)
  expect(sources[0].start).toHaveBeenCalledWith(.24)
  expect(sources[1].start.mock.calls[0][0]).toBeCloseTo(.28)
  expect(audio.mouth()).toBe(0)
  device().currentTime = .25
  expect(audio.mouth()).toBe(1)
  device().currentTime = .27
  expect(audio.mouth()).toBe(0)
  device().currentTime = .29
  expect(audio.mouth()).toBe(1)
  expect(audio.isPlaying).toBe(true)
  audio.interrupt()
  expect(audio.isPlaying).toBe(false)
  for (const source of sources) expect(source.stop).toHaveBeenCalledOnce()
  device().currentTime = 5
  audio.play(frame.buffer)
  expect(sources[2].start).toHaveBeenCalledWith(5.24)
  audio.close()
  expect(sources[2].stop).toHaveBeenCalledOnce()
  expect(fail).not.toHaveBeenCalled()
})

it('distinguishes system microphone mute from the user toggle and releases both listeners', async () => {
  const { audio, mic, inputChange } = setup()
  await audio.open()
  expect(audio.inputMuted).toBe(false)
  mic.track.muted = true
  mic.track.onmute()
  expect(audio.inputMuted).toBe(true)
  audio.setMuted(true)
  mic.track.muted = false
  mic.track.onunmute()
  expect(audio.inputMuted).toBe(true)
  audio.setMuted(false)
  expect(audio.inputMuted).toBe(false)
  expect(inputChange).toHaveBeenCalledTimes(2)
  audio.close()
  expect(mic.track.onmute).toBeNull()
  expect(mic.track.onunmute).toBeNull()
})

it.each([16000, 24000])('keeps a separate audible tail under continuous %i Hz silence', async rate => {
  const { audio, device } = setup()
  await audio.open()
  audio.setOutputRate(rate)
  const samples = new Int16Array(rate * .04)
  samples.fill(8000, 0, samples.length / 2)
  expect(audio.play(samples.buffer)).toBe(true)
  expect(audio.remainingMs).toBeCloseTo(280)
  expect(audio.voiceRemainingMs).toBeCloseTo(260)
  samples.fill(0)
  for (let i = 1; i <= 80; i++) {
    device().currentTime = i * .04
    expect(audio.play(samples.buffer)).toBe(false)
    expect(audio.isPlaying).toBe(true)
    expect(audio.voiceRemainingMs).toBeCloseTo(Math.max(0, 260 - 40 * i))
  }
  samples.fill(8000)
  expect(audio.play(samples.buffer)).toBe(true)
  expect(audio.voiceRemainingMs).toBeGreaterThan(0)
  audio.interrupt()
  expect(audio.voiceRemainingMs).toBe(0)
  audio.close()
})

it('tracks the device cursor even when rendering has run ahead of output', async () => {
  const { audio, device } = setup()
  await audio.open()
  let played = .25
  Object.assign(device(), { getOutputTimestamp: () => ({ contextTime: played }) })
  audio.play(new Int16Array(1600).fill(9000).buffer)
  device().currentTime = .5
  expect(audio.remainingMs).toBeCloseTo(90)
  expect(audio.mouth()).toBe(1)
  played = .35
  expect(audio.remainingMs).toBe(0)
  expect(audio.isPlaying).toBe(false)
  expect(audio.mouth()).toBe(0)
  audio.close()
})

it('stops instead of playing an unexpected sample rate at the wrong speed', async () => {
  const { audio, fail, mic } = setup()
  await audio.open()
  audio.setOutputRate(32000)
  expect(fail).toHaveBeenCalledOnce()
  expect(mic.track.stop).toHaveBeenCalledOnce()
})

it('releases a late permission grant after hangup without closing a new call', async () => {
  const { audio, getUserMedia, mic, fail } = setup()
  let allow!: (stream: typeof mic) => void
  getUserMedia.mockReturnValueOnce(new Promise(resolve => { allow = resolve }))
  const first = audio.open()
  audio.close()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  await audio.open()
  const old = microphone()
  allow(old)
  await Promise.resolve()
  expect(old.track.stop).toHaveBeenCalledOnce()
  expect(mic.track.stop).not.toHaveBeenCalled()
  expect(fail).not.toHaveBeenCalled()
  mic.track.onended()
  expect(fail).toHaveBeenCalledOnce()
  expect(mic.track.stop).toHaveBeenCalledOnce()
})

it('rejects denied permission without leaving an open audio device or timer', async () => {
  const { audio, getUserMedia, device, fail } = setup()
  getUserMedia.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
  await expect(audio.open()).rejects.toThrow('允许此网站使用麦克风')
  expect(device().close).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  expect(fail).not.toHaveBeenCalled()
})
