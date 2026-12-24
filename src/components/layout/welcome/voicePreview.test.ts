import { afterEach, expect, it, vi } from 'vitest'
import { loadWelcomeVoice, shouldShowWelcome, WELCOME_VERSION } from '@/lib/welcomePolicy'
import { createWelcomeVoice, primeWelcomeVoice } from './voicePreview'

class Speaker {
  static instances: Speaker[] = []
  constructor() { Speaker.instances.push(this) }
  src = ''
  currentTime = 0
  paused = true
  onplaying?: () => void
  onended?: () => void
  play = vi.fn(async () => { this.paused = false; this.onplaying?.() })
  pause() { this.paused = true }
  removeAttribute() { this.src = '' }
  load() {}
}

function setup(saveData = false, failPrefetch = false) {
  const hidden = { hidden: false }
  const requests = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(
    async () => new Response(new Uint8Array([255, 0])))
  if (failPrefetch) requests.mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', requests)
  vi.stubGlobal('document', hidden)
  vi.stubGlobal('navigator', { connection: { saveData } })
  vi.stubGlobal('Audio', Speaker)
  primeWelcomeVoice()
  primeWelcomeVoice()
  const player = createWelcomeVoice()
  const files = () => requests.mock.calls.map(([url]) => url.split('/').pop()).filter(file => file?.endsWith('.mp3'))
  return { player, hidden, requests, files, media: Speaker.instances[0]! }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  Speaker.instances = []
})

it('reuses one player, keeps just one cue ahead, aborts skipped lines and pauses while hidden', async () => {
  const { player, media, files, hidden, requests } = setup()
  expect(files()).toEqual(['hello.mp3'])
  player.speak('hello', () => 'tour')
  await vi.waitFor(() => expect(files()).toEqual(['hello.mp3', 'tour.mp3']))
  expect(player.mouth()).toBe(1)
  hidden.hidden = true
  player.visibility()
  expect(media.paused).toBe(true)
  hidden.hidden = false
  player.visibility()
  expect(media.paused).toBe(false)
  player.speak('tour', () => 'ai')
  await vi.waitFor(() => expect(files()).toEqual(['hello.mp3', 'tour.mp3', 'ai.mp3']))
  player.speak('cookies', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledTimes(4))
  expect(requests.mock.calls.find(([url]) => url.endsWith('ai.mp3'))?.[1].signal?.aborted).toBe(true)
  expect(Speaker.instances).toHaveLength(1)
  expect(files()).toEqual(['hello.mp3', 'tour.mp3', 'ai.mp3', 'cookies.mp3'])
  player.dispose()
  expect(media.paused).toBe(true)
  expect(media.src).toBe('')
})

it('pauses at the current position, stays silent over page changes and blocks prefetch while muted', async () => {
  const { player, media, files, hidden, requests } = setup()
  player.speak('hello', () => 'tour')
  await vi.waitFor(() => expect(media.paused).toBe(false))
  media.currentTime = 1.2
  player.setMuted(true)
  expect(player.mouth()).toBe(0)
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
  expect(player.mouth()).toBe(0)
  expect(files()).toEqual(['hello.mp3', 'tour.mp3'])
  player.setMuted(false)
  expect(player.playing()).toBe(false)
  player.speak('ai', () => undefined)
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(files()).toEqual(['hello.mp3', 'tour.mp3', 'ai.mp3'])
  player.dispose()
})

it('cancels an unfinished prefetch when muted and reuses a finished one when enabled', async () => {
  const { player, media, files, requests } = setup()
  await vi.waitFor(() => expect(files()).toEqual(['hello.mp3']))
  await new Promise(resolve => setTimeout(resolve, 0))
  player.setMuted(true)
  player.speak('hello', () => 'tour')
  player.setMuted(false)
  requests.mockImplementationOnce((_, options) => new Promise<Response>((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  }))
  player.speak('hello', () => 'tour')
  await vi.waitFor(() => expect(media.paused).toBe(false))
  expect(files()).toEqual(['hello.mp3', 'tour.mp3'])
  player.setMuted(true)
  expect(requests.mock.calls.find(([url]) => url.endsWith('tour.mp3'))?.[1].signal?.aborted).toBe(true)
  player.dispose()
})

it('skips speculation on data saver and never starts an old clip after a rapid skip', async () => {
  const { player, media, files } = setup(true)
  expect(files()).toEqual([])
  player.speak('hello', () => 'tour')
  player.speak('cookies', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledTimes(1))
  expect(files()).toEqual(['hello.mp3', 'cookies.mp3'])
  player.dispose()
})

it('waits for the output clock, stops a skipped line and releases the device on dismissal', async () => {
  const { player, media, hidden } = setup()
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
  player.warm()
  player.speak('hello', () => 'tour')
  await vi.waitFor(() => expect(device.decodeAudioData).toHaveBeenCalledOnce())
  expect(source.start).not.toHaveBeenCalled()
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
  player.setMuted(true)
  player.warm()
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

it('retries a failed prefetch once on demand and falls back if Web Audio cannot decode it', async () => {
  const { player, media, files } = setup(false, true)
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    async decodeAudioData() { throw new Error('Unsupported codec') }
    async close() {}
  })
  player.warm()
  player.speak('hello', () => undefined)
  await vi.waitFor(() => expect(media.play).toHaveBeenCalledOnce())
  expect(files()).toEqual(['hello.mp3', 'hello.mp3'])
  player.visibility()
  expect(media.play).toHaveBeenCalledOnce()
  player.dispose()
})

it('does not hold the text and mouth at zero while the recording is pending', async () => {
  const { player, requests } = setup(true)
  requests.mockImplementationOnce((_, options) => new Promise<Response>((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  }))
  player.speak('tour', () => undefined)
  expect(player.time()).toBeUndefined()
  expect(player.mouth()).toBeUndefined()
  player.dispose()
})

it('enables voice by default for the desktop notice and keeps preview switches local', async () => {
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
