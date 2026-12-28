import { firstRecordedLine, lines, recordingFor } from './lines'
import { afterEach, expect, it, vi } from 'vitest'
import { loadWelcomeVoice, shouldShowWelcome, WELCOME_VERSION } from '@/lib/welcomePolicy'
import { createWelcomeVoice } from './voicePreview'

class Speaker {
  static instances: Speaker[] = []
  constructor() { Speaker.instances.push(this) }
  src = ''
  currentTime = 0
  paused = true
  onplaying?: () => void
  onended?: () => void
  onwaiting?: () => void
  play = vi.fn(async () => { this.paused = false; this.onplaying?.() })
  pause() { this.paused = true }
  removeAttribute() { this.src = '' }
  load() {}
}

function setup(saveData = false) {
  const hidden = { hidden: false }
  const requests = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(
    async () => new Response(new Uint8Array([255, 0])))
  vi.stubGlobal('fetch', requests)
  vi.stubGlobal('document', hidden)
  vi.stubGlobal('navigator', { connection: { saveData } })
  vi.stubGlobal('Audio', Speaker)
  const muted = vi.fn(), playback = vi.fn(), ended = vi.fn()
  const player = createWelcomeVoice({ muted, playback, ended })
  const files = () => requests.mock.calls.map(([url]) => url.split('/').pop()).filter(file => file?.endsWith('.mp3'))
  return { player, muted, playback, ended, hidden, requests, files, media: Speaker.instances[0]! }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  Speaker.instances = []
})

it('starts voice and the speaker hint on Nichika without dropping the silent intro', () => {
  expect(lines.slice(0, firstRecordedLine).map(line => line.cue)).toEqual(['welcome', 'interaction', 'farewell'])
  expect(lines[firstRecordedLine]?.cue).toBe('hello')
  expect(lines.map(line => recordingFor(line.cue))).toEqual([
    undefined, undefined, undefined, 'hello', 'tour', 'ai', 'unavailable', 'cookies', 'declined',
  ])
  expect(recordingFor('weather', { kind: 'sun', clip: 'hot', text: '' })).toBe('hot')
  expect(recordingFor('weather', { kind: 'rain', text: '' })).toBe('rain')
})

it('opens muted even with autoplay allowed and never requests voice on navigation alone', () => {
  const { player, requests, media, hidden, playback } = setup()
  const device = vi.fn()
  vi.stubGlobal('AudioContext', device)
  for (const line of lines) {
    player.speak(line.cue, () => 'tour')
    hidden.hidden = true
    player.visibility()
    hidden.hidden = false
    player.visibility()
  }
  expect(device).not.toHaveBeenCalled()
  expect(requests).not.toHaveBeenCalled()
  expect(media.play).not.toHaveBeenCalled()
  expect(playback).not.toHaveBeenCalled()
  expect(player.playing()).toBe(false)
  expect(player.mouth()).toBeUndefined()
  player.dispose()
})

it('returns to mute after a denial, even if the next gesture changes speakers or accepts a choice', async () => {
  const { player, media, files, hidden, muted, playback } = setup()
  media.play.mockRejectedValueOnce(new DOMException('Needs a click', 'NotAllowedError'))
  player.setMuted(false)
  player.speak('welcome', () => 'interaction')
  await vi.waitFor(() => expect(muted).toHaveBeenLastCalledWith(true))
  expect(player.playing()).toBe(false)
  hidden.hidden = true
  player.visibility()
  hidden.hidden = false
  player.visibility()
  player.speak('interaction', () => 'farewell')
  player.speak('hello', () => 'tour')
  player.speak('cookies', () => undefined)
  expect(playback).not.toHaveBeenCalled()
  expect(media.play).toHaveBeenCalledOnce()
  expect(files()).toEqual(['welcome.mp3'])
  player.setMuted(false)
  player.speak('cookies', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledTimes(2))
  expect(files()).toEqual(['welcome.mp3', 'cookies.mp3'])
  player.dispose()
})

it('lets only an explicit unmute resume a blocked recording and preserves the playhead', async () => {
  const { player, media, muted, files, playback } = setup(true)
  player.setMuted(false)
  player.speak('welcome', () => 'interaction')
  expect(playback).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(playback).toHaveBeenLastCalledWith(true))
  media.onwaiting!()
  expect(playback).toHaveBeenLastCalledWith(false)
  media.onplaying!()
  expect(playback).toHaveBeenLastCalledWith(true)
  media.currentTime = 1.25
  player.setMuted(true)
  expect(playback).toHaveBeenLastCalledWith(false)
  media.play.mockRejectedValueOnce(new DOMException('Gesture required', 'NotAllowedError'))
  player.setMuted(false)
  await vi.waitFor(() => expect(muted).toHaveBeenLastCalledWith(true))
  expect(playback).toHaveBeenLastCalledWith(false)
  player.setMuted(false)
  expect(playback).toHaveBeenLastCalledWith(true)
  expect(media.currentTime).toBe(1.25)
  expect(files()).toEqual(['welcome.mp3'])
  media.onended!()
  expect(playback).toHaveBeenLastCalledWith(false)
  player.dispose()
})

it('supports prefetch across speakers when both have recordings and only finishes the current line', async () => {
  const { player, media, files, ended } = setup()
  player.setMuted(false)
  const [intro, actions, farewell, hello, tour] = lines
  player.speak(intro.cue, () => actions.cue)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  player.speak(actions.cue, () => farewell.cue)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  player.speak(farewell.cue, () => hello.cue)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(files()).toEqual(['welcome.mp3', 'interaction.mp3', 'farewell.mp3', 'hello.mp3'])
  const finish = media.onended!
  expect(ended).not.toHaveBeenCalled()
  finish()
  expect(ended).toHaveBeenCalledOnce()
  player.speak(hello.cue, () => tour.cue)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  finish()
  expect(player.playing()).toBe(true)
  expect(ended).toHaveBeenCalledOnce()
  expect(files().at(-1)).toBe('tour.mp3')
  player.dispose()
})

it('reuses one player, keeps just one cue ahead, aborts skipped lines and pauses while hidden', async () => {
  const { player, media, files, hidden, requests } = setup()
  player.setMuted(false)
  player.speak('welcome', () => 'tour')
  await vi.waitFor(() => expect(files()).toEqual(['welcome.mp3', 'tour.mp3']))
  expect(player.mouth()).toBe(1)
  hidden.hidden = true
  player.visibility()
  expect(media.paused).toBe(true)
  hidden.hidden = false
  player.visibility()
  expect(media.paused).toBe(false)
  player.speak('tour', () => 'ai')
  await vi.waitFor(() => expect(files()).toEqual(['welcome.mp3', 'tour.mp3', 'ai.mp3']))
  player.speak('cookies', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledTimes(4))
  expect(requests.mock.calls.find(([url]) => url.endsWith('ai.mp3'))?.[1].signal?.aborted).toBe(true)
  expect(Speaker.instances).toHaveLength(1)
  expect(files()).toEqual(['welcome.mp3', 'tour.mp3', 'ai.mp3', 'cookies.mp3'])
  player.dispose()
  expect(media.paused).toBe(true)
  expect(media.src).toBe('')
})

it('pauses at the current position, stays silent over page changes and blocks prefetch while muted', async () => {
  const { player, media, files, hidden, requests } = setup()
  player.setMuted(false)
  player.speak('welcome', () => 'tour')
  await vi.waitFor(() => expect(media.paused).toBe(false))
  media.currentTime = 1.2
  player.setMuted(true)
  expect(player.mouth()).toBeUndefined()
  expect(player.time()).toBeUndefined()
  expect(player.playing()).toBe(false)
  expect(requests.mock.calls.find(([url]) => url.endsWith('tour.mp3'))?.[1].signal?.aborted).toBe(false)
  hidden.hidden = true
  player.visibility()
  hidden.hidden = false
  player.visibility()
  expect(media.paused).toBe(true)
  player.setMuted(false)
  expect(player.time()).toBe(1.2)
  expect(media.paused).toBe(false)
  player.setMuted(true)
  player.speak('ai', () => 'cookies')
  expect(player.mouth()).toBeUndefined()
  expect(files()).toEqual(['welcome.mp3', 'tour.mp3'])
  player.setMuted(false)
  expect(player.playing()).toBe(false)
  player.speak('ai', () => undefined)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(files()).toEqual(['welcome.mp3', 'tour.mp3', 'ai.mp3'])
  player.dispose()
})

it('cancels an unfinished prefetch when muted and reuses a finished one when enabled', async () => {
  const { player, media, files, requests } = setup()
  player.setMuted(false)
  player.speak('welcome', () => 'interaction')
  await vi.waitFor(() => expect(files()).toEqual(['welcome.mp3', 'interaction.mp3']))
  player.setMuted(true)
  player.speak('interaction', () => 'tour')
  player.setMuted(false)
  requests.mockImplementationOnce((_, options) => new Promise<Response>((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  }))
  player.speak('interaction', () => 'tour')
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(files()).toEqual(['welcome.mp3', 'interaction.mp3', 'tour.mp3'])
  player.setMuted(true)
  expect(requests.mock.calls.find(([url]) => url.endsWith('tour.mp3'))?.[1].signal?.aborted).toBe(true)
  player.dispose()
})

it('skips speculation on data saver and never starts an old clip after a rapid skip', async () => {
  const { player, media, files } = setup(true)
  player.setMuted(false)
  expect(files()).toEqual([])
  player.speak('welcome', () => 'tour')
  player.speak('cookies', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledTimes(1))
  expect(files()).toEqual(['welcome.mp3', 'cookies.mp3'])
  player.dispose()
})

it('waits for the output clock, stops a skipped line and releases the device on dismissal', async () => {
  const { player, media, hidden, playback } = setup()
  const source = { connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn() }
  const clock = { contextTime: 0 }
  class Output {
    state = 'running'
    currentTime = 1
    getOutputTimestamp = () => clock
    createBufferSource = () => source
    decodeAudioData = vi.fn(async () => ({}))
    suspend = vi.fn(async () => { this.state = 'suspended' })
    resume = vi.fn(async () => { this.state = 'running' })
    close = vi.fn(async () => {})
  }
  const device = new Output()
  vi.stubGlobal('AudioContext', class { constructor() { return device } })
  player.setMuted(false)
  player.speak('welcome', () => 'tour')
  await vi.waitFor(() => expect(device.decodeAudioData).toHaveBeenCalledOnce())
  expect(source.start).not.toHaveBeenCalled()
  expect(playback).not.toHaveBeenCalled()
  expect(player.time()).toBeUndefined()
  player.speak('tour', () => undefined)
  await vi.waitFor(() => expect(device.decodeAudioData).toHaveBeenCalledTimes(2))
  clock.contextTime = .95
  await vi.waitFor(() => expect(source.start).toHaveBeenCalledOnce())
  const start = source.start.mock.calls[0]![0]
  expect(start).toBeGreaterThan(device.currentTime)
  expect(player.time()).toBe(0)
  clock.contextTime = start + .35
  device.currentTime = start + .5
  expect(player.time()).toBeCloseTo(.35)
  expect(media.play).not.toHaveBeenCalled()
  expect(playback).toHaveBeenLastCalledWith(true)
  player.setMuted(true)
  expect(playback).toHaveBeenLastCalledWith(false)
  player.visibility()
  expect(device.state).toBe('suspended')
  expect(device.resume).not.toHaveBeenCalled()
  player.setMuted(false)
  expect(player.time()).toBeCloseTo(.35)
  expect(source.start).toHaveBeenCalledOnce()
  hidden.hidden = true
  player.visibility()
  expect(device.suspend).toHaveBeenCalledTimes(3)
  hidden.hidden = false
  player.visibility()
  expect(device.resume).toHaveBeenCalledTimes(2)
  player.dispose()
  expect(device.close).toHaveBeenCalledOnce()
  expect(source.stop).toHaveBeenCalledOnce()
  expect(source.disconnect).toHaveBeenCalledOnce()
})

it('keeps the next page silent when the browser denies Web Audio on returning to the tab', async () => {
  const { player, hidden, playback, muted, media, files } = setup(true)
  const resume = vi.fn().mockRejectedValue(new DOMException('Gesture required', 'NotAllowedError'))
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    currentTime = 1
    createBufferSource = () => ({ start() {}, connect() {}, stop() {}, disconnect() {} })
    async decodeAudioData() { return {} }
    async suspend() { this.state = 'suspended' }
    resume = resume
    async close() {}
  })
  player.setMuted(false)
  player.speak('welcome', () => undefined)
  await vi.waitFor(() => expect(playback).toHaveBeenLastCalledWith(true))
  hidden.hidden = true
  player.visibility()
  expect(playback).toHaveBeenLastCalledWith(false)
  hidden.hidden = false
  player.visibility()
  await vi.waitFor(() => expect(muted).toHaveBeenLastCalledWith(true))
  player.speak('interaction', () => undefined)
  player.visibility()
  expect(resume).toHaveBeenCalledOnce()
  expect(files()).toEqual(['welcome.mp3'])
  expect(player.playing()).toBe(false)
  expect(media.play).not.toHaveBeenCalled()
  player.dispose()
})

it('retries a failed prefetch once on demand and falls back if Web Audio cannot decode it', async () => {
  const { player, media, files, requests } = setup()
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    async decodeAudioData() { throw new Error('Unsupported codec') }
    async close() {}
  })
  player.setMuted(false)
  player.speak('welcome', () => 'interaction')
  requests.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await vi.waitFor(() => expect(files()).toEqual(['welcome.mp3', 'interaction.mp3']))
  player.speak('interaction', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledTimes(2))
  expect(files()).toEqual(['welcome.mp3', 'interaction.mp3', 'interaction.mp3'])
  player.visibility()
  expect(media.play).toHaveBeenCalledTimes(2)
  player.dispose()
})

it('does not hold the text and mouth at zero while the recording is pending', async () => {
  const { player, requests } = setup(true)
  player.setMuted(false)
  requests.mockImplementationOnce((_, options) => new Promise<Response>((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  }))
  player.speak('tour', () => undefined)
  expect(player.time()).toBeUndefined()
  expect(player.mouth()).toBeUndefined()
  player.dispose()
})

it('offers the voice switch for the desktop notice and keeps preview switches local', async () => {
  vi.stubEnv('VITE_WELCOME_VOICE', undefined)
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  vi.stubGlobal('location', { search: '' })
  vi.stubGlobal('localStorage', { getItem: () => null })
  expect(shouldShowWelcome()).toBe(true)
  expect((await loadWelcomeVoice())?.createWelcomeVoice).toBe(createWelcomeVoice)

  vi.stubGlobal('localStorage', { getItem: () => WELCOME_VERSION })
  expect(shouldShowWelcome()).toBe(false)
  vi.stubGlobal('location', { search: '?welcome=1&voice=0' })
  expect(shouldShowWelcome()).toBe(true)
  expect(loadWelcomeVoice()).toBeUndefined()
  vi.stubGlobal('location', { search: '?welcome=1&voice=1' })
  expect((await loadWelcomeVoice())?.createWelcomeVoice).toBe(createWelcomeVoice)

  vi.stubEnv('VITE_WELCOME_VOICE', 'false')
  expect(loadWelcomeVoice()).toBeUndefined()
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
  expect(shouldShowWelcome()).toBe(false)
})
