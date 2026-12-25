import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, nextTick, onBeforeUnmount } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { getLyrics } from '@/api/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import { createPetState, FRAMES } from './state'
import { usePetAutonomy } from './usePetAutonomy'
import { usePetLyrics } from './usePetLyrics'
import { usePetSinging } from './usePetSinging'
import { usePetWalk } from './usePetWalk'
import { useSpeechBubble } from './useSpeechBubble'

vi.mock('@/api/music', () => ({ getLyrics: vi.fn() }))
vi.mock('./drawWalk', () => ({ drawProfile() {} }))

// Keep the song timers and the display clock independent. Missing a frame
// must not prevent the player from receiving a new audio signal.
const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const frames = new Map<number, FrameRequestCallback>()
const { audioEl, hasSignal } = useAudioAnalyzer()
let unmount: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  setActivePinia(createPinia())
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true, querySelector: () => null,
  }))
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    innerWidth: 1600, innerHeight: 900,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  }))
  vi.stubGlobal('Image', class { async decode() {} })
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.mocked(getLyrics).mockResolvedValue('[00:01]A\n[00:10]B\n[00:45]C')
  const store = useMusicStore()
  store.songs = [{ filename: 'song.mp3', title: 'Test', artist: 'Test', hasLyrics: true }]
  store.play(0)
  store.currentTime = 30
  audioEl.value = Object.assign(new EventTarget(), {
    paused: false, ended: false, seeking: false, readyState: 4, currentTime: 30, duration: 120,
  }) as unknown as HTMLAudioElement
  hasSignal.value = true
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  hasSignal.value = false
  audioEl.value = null
  frames.clear()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function frame(ms: number) {
  vi.advanceTimersByTime(ms)
  const callbacks = [...frames.values()]
  frames.clear()
  for (const fn of callbacks) fn(performance.now())
}

async function mountPet() {
  const store = useMusicStore()
  let state!: ReturnType<typeof createPetState>
  let singing!: ReturnType<typeof usePetSinging>
  let walk!: ReturnType<typeof usePetWalk>
  let auto!: ReturnType<typeof usePetAutonomy>
  const app = host.createApp({
    setup() {
      state = createPetState()
      singing = usePetSinging(state, vi.fn())
      onBeforeUnmount(singing.stopAllSinging)
      const bubble = useSpeechBubble()
      const lyrics = usePetLyrics(state, bubble)
      walk = usePetWalk(state, bubble.isMusicMode, singing.putAwayMic, vi.fn(),
        vi.fn(), undefined, singing.takeMic)
      walk.root.value = { style: { translate: '' } } as HTMLElement
      const ctx = { save() {}, restore() {}, scale() {}, translate() {}, clearRect() {}, drawImage() {} }
      walk.canvas.value = { getContext: () => ctx } as unknown as HTMLCanvasElement
      auto = usePetAutonomy(state, walk, lyrics, () => bubble.visible.value)
      return () => null
    },
  })
  app.mount({})
  unmount = () => app.unmount()
  await nextTick()
  await nextTick()
  const start = vi.spyOn(walk, 'start')
  async function stroll() {
    expect(auto.check(performance.now(), false)).toBe(true)
    await start.mock.results[0]!.value
    expect(state.walking.value).toBe(true)
    expect(state.showFrame.value).toBe(FRAMES.idle)
    frame(700)
  }
  async function pause() {
    store.isPlaying = false
    hasSignal.value = false
    Object.assign(audioEl.value!, { paused: true })
    await nextTick()
  }
  return { state, auto, stroll, pause, store, singing }
}

describe('listening to Nichika', () => {
  it('puts the microphone away during a walk and resumes on the same signal', async () => {
    const filename = 'ECLIPSE_4a41e344.mp3'
    useMusicStore().songs[0]!.filename = filename
    const { state, stroll, singing, store } = await mountPet()
    await stroll()
    store.selectPerformance(filename, 'nichika')
    await nextTick()
    frame(1600)
    singing.tryResumeSinging()
    frame(400)
    expect(state.singingState.value).toBeNull()
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    expect(frames.size).toBe(0)
    store.selectPerformance(filename, undefined)
    await nextTick()
    frame(310)
    expect(state.showFrame.value).toBe(FRAMES['singing-1'])
    expect(getLyrics).toHaveBeenCalledOnce()
  })

  it('never requests lyrics while listening and stops emitting on hide, pause and unmount', async () => {
    const filename = 'ECLIPSE_4a41e344.mp3'
    const music = useMusicStore()
    music.songs[0]!.filename = filename
    music.selectPerformance(filename, 'nichika')
    const { state, pause, store } = await mountPet()
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    expect(state.singingState.value).toBeNull()
    expect(getLyrics).not.toHaveBeenCalled()
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event('visibilitychange'))
    frame(5000)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    Object.assign(document, { hidden: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    await pause()
    frame(5000)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    store.isPlaying = hasSignal.value = true
    await nextTick()
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    unmount?.()
    unmount = undefined
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('singing across an interlude walk', () => {
  it('keeps the microphone and stays seated through an instrumental break', async () => {
    const { state, auto } = await mountPet()
    state.seated.value = true
    expect(auto.check(performance.now(), false)).toBe(false)
    frame(320)
    expect(state.singingState.value).toBeTruthy()
    expect(state.action.value).toBe('sway')
    expect(state.walking.value).toBe(false)
  })

  it('returns to the microphone once without reloading the lyrics or restarting the intro', async () => {
    const { state, stroll, pause } = await mountPet()
    await stroll()
    frame(1600)
    expect(state.walking.value).toBe(false)
    expect(state.showFrame.value).toBe(FRAMES.idle)
    vi.advanceTimersByTime(90)
    expect(state.showFrame.value).toBe(FRAMES['singing-1'])
    expect(state.singingNotes.value).toHaveLength(0)
    expect(getLyrics).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(1)
    await pause()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cannot pick the microphone back up after a pause during the walk', async () => {
    const { state, stroll, pause } = await mountPet()
    await stroll()
    await pause()
    frame(260)
    vi.advanceTimersByTime(500)
    expect(state.walking.value).toBe(false)
    expect(state.singingState.value).toBeNull()
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the new singing timer when the final walk frame arrives after pause and resume', async () => {
    const { state, stroll, pause, store } = await mountPet()
    await stroll()
    await pause()
    vi.advanceTimersByTime(30)
    store.isPlaying = true
    Object.assign(audioEl.value!, { paused: false })
    await nextTick()
    vi.advanceTimersByTime(250)
    hasSignal.value = true
    await nextTick()
    const newTimer = state.t.singingTimer
    expect(newTimer).not.toBeNull()
    frame(20)
    expect(state.walking.value).toBe(false)
    expect(state.t.singingTimer).toBe(newTimer)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(30)
    await pause()
    vi.advanceTimersByTime(400)
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a live singing bounce when paused and lets old notes expire', async () => {
    const { state, pause } = await mountPet()
    frame(320)
    expect(state.actionProgress.value).toBeGreaterThan(0)
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    await pause()
    expect(frames.size).toBe(0)
    expect(state.action.value).toBe('idle')
    expect(state.actionProgress.value).toBe(0)
    vi.advanceTimersByTime(3500)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the cooldown across collapse and remount within the same page', async () => {
    const original = await mountPet()
    await original.stroll()
    const deadline = usePetEnvStore().nextInterludeAt
    expect(deadline).toBeGreaterThanOrEqual(6500)
    expect(deadline).toBeLessThanOrEqual(9000)
    expect(usePetEnvStore().nextStrollAt).toBe(0)
    unmount?.()
    expect(vi.getTimerCount()).toBe(0)
    expect(frames.size).toBe(0)
    const reopened = await mountPet()
    expect(reopened.auto.check(deadline - 1, false)).toBe(false)
    expect(reopened.auto.check(deadline, false)).toBe(true)
  })
})
