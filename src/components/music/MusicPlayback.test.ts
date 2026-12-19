import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, effectScope, nextTick, ref, shallowRef, ssrContextKey } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { getLyrics } from '@/api/music'
import { useMusicStore } from '@/stores/music'
import { useLive2DSinging } from '../layout/pet/live2d/useLive2DSinging'
import { useSpeechBubble } from '../layout/pet/useSpeechBubble'
import MusicControls from './MusicControls.vue'

vi.mock('@/api/music', async original => ({
  ...await original<typeof import('@/api/music')>(), getLyrics: vi.fn(),
}))
const media = { currentTime: 3, paused: false, ended: false, seeking: false, readyState: 4 }
vi.mock('@/composables/useAudioAnalyzer', () => ({
  useAudioAnalyzer: () => ({
    audioEl: shallowRef(media), hasSignal: ref(true),
    connect() {}, disconnect() {}, resume() {},
  }),
}))

const track = (value: number) => new Response(new Uint8Array(24 * 30).fill(value), {
  headers: { 'Content-Type': 'application/octet-stream' },
})
const fetchTrack = vi.fn<typeof fetch>()
let scope: ReturnType<typeof effectScope>
let unmount: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchTrack.mockResolvedValue(track(255)))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  vi.stubGlobal('localStorage', { getItem: () => null })
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.mocked(getLyrics).mockResolvedValue('[00:01.00]First\n[00:20.00]Second')
  setActivePinia(createPinia())
  const store = useMusicStore()
  store.songs = [{ filename: 'song.mp3', title: 'Song', artist: 'Test', hasLyrics: true, lipSyncVersion: 'v1' }]
  store.play(0)
  media.currentTime = store.currentTime = 3
  scope = effectScope()
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  scope.stop()
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('keeps the record slide direction across wraps and playlist selections', () => {
  const store = useMusicStore()
  store.songs.push(
    { filename: 'second.mp3', title: 'Second', artist: 'Test' },
    { filename: 'third.mp3', title: 'Third', artist: 'Test' },
  )
  store.prev()
  expect([store.currentIndex, store.slideDirection]).toEqual([2, -1])
  store.next()
  expect([store.currentIndex, store.slideDirection]).toEqual([0, 1])
  store.play(2)
  expect(store.slideDirection).toBe(1)
  store.play(1)
  expect(store.slideDirection).toBe(-1)
  store.shuffleMode = 'on'
  store.next()
  expect(store.slideDirection).toBe(1)
})

async function sing() {
  let render!: () => void
  let mouth = -1
  const internalModel = {
    on(_: string, fn: () => void) { render = fn }, off() {},
    coreModel: { setParameterValueById(id: string, value: number) {
      if (id === 'ParamMouthOpenY') mouth = value
    } },
  }
  const bubble = useSpeechBubble()
  const singing = scope.run(() => useLive2DSinging(
    shallowRef({ internalModel }), bubble, ref(false), vi.fn(), vi.fn(),
  ))!
  await singing.startSinging()
  await vi.advanceTimersByTimeAsync(0)
  return { store: useMusicStore(), bubble, mouth: () => { render(); return mouth } }
}

// Vitest runs Vue SFCs in SSR mode. Mount the setup hooks with a dummy
// renderer and drive the controls directly, without a decoder or a DOM.
function mountPlayer() {
  vi.spyOn(useMusicStore(), 'fetchList').mockResolvedValue()
  const app = createRenderer<object, object>({
    createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
    patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
    parentNode: () => null, nextSibling: () => null,
  }).createApp({ ...MusicControls, render: () => null })
  app.provide(ssrContextKey, {})
  const vm = app.mount({})
  unmount = () => app.unmount()
  const { setupState } = vm.$ as unknown as { setupState: {
    audio: typeof media & { play: () => void; pause: () => void }
    seek: (event: { target: { value: string } }) => void
    onTimeUpdate: () => void
    onEnded: () => void
  } }
  setupState.audio = Object.assign(media, { play: vi.fn(), pause: vi.fn() })
  return setupState
}

describe('media clock and Live2D mouth', () => {
  it('drops old samples on a same-file revision even if the new track fails', async () => {
    const { store, mouth } = await sing()
    expect(mouth()).toBe(1)
    fetchTrack.mockRejectedValueOnce(new Error('offline'))
    store.currentSong!.lipSyncVersion = 'v2'
    await vi.advanceTimersByTimeAsync(0)
    expect(mouth()).toBeLessThan(0.54)
    expect(fetchTrack).toHaveBeenCalledTimes(2)
    expect(getLyrics).toHaveBeenCalledOnce()
    fetchTrack.mockResolvedValueOnce(track(90))
    store.currentSong!.lipSyncVersion = 'v3'
    await vi.advanceTimersByTimeAsync(0)
    expect(mouth()).toBeCloseTo(90 / 255)
  })

  it('does not publish a late response after a version is withdrawn for regeneration', async () => {
    const { store, mouth } = await sing()
    let complete!: (response: Response) => void
    fetchTrack.mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    store.currentSong!.lipSyncVersion = 'v2'
    await nextTick()
    const signal = fetchTrack.mock.calls.at(-1)?.[1]?.signal
    fetchTrack.mockResolvedValueOnce(new Response(null, { status: 404 }))
    store.currentSong!.lipSyncVersion = null
    store.currentSong!.hasLipSync = false
    await vi.advanceTimersByTimeAsync(0)
    expect(signal?.aborted).toBe(true)
    complete(track(255))
    await vi.advanceTimersByTimeAsync(0)
    expect(mouth()).toBeLessThan(0.54)
    fetchTrack.mockResolvedValueOnce(track(88))
    await vi.advanceTimersByTimeAsync(1500)
    expect(mouth()).toBeCloseTo(88 / 255)
    expect(getLyrics).toHaveBeenCalledOnce()
  })

  it('releases and reacquires lyrics for the same file without a song switch', async () => {
    const { store, mouth, bubble } = await sing()
    store.currentSong!.hasLyrics = false
    await nextTick()
    expect(mouth()).toBe(0)
    expect(bubble.visible.value).toBe(false)
    expect(fetchTrack).toHaveBeenCalledOnce()
    fetchTrack.mockResolvedValueOnce(track(60))
    store.currentSong!.hasLyrics = true
    await vi.advanceTimersByTimeAsync(0)
    expect(getLyrics).toHaveBeenCalledTimes(2)
    expect(bubble.visible.value).toBe(true)
    expect(mouth()).toBeCloseTo(60 / 255)
  })

  it('closes on a slider seek into a break and follows native seeks and repeat immediately', async () => {
    const player = mountPlayer()
    const { store, mouth, bubble } = await sing()
    expect(mouth()).toBe(1)
    player.seek({ target: { value: '12' } })
    expect(store.currentTime).toBe(12)
    await nextTick()
    expect(mouth()).toBe(0)
    player.audio.currentTime = 21
    player.onTimeUpdate()
    await nextTick()
    expect(store.currentTime).toBe(21)
    expect(bubble.original.value).toBe('Second')
    expect(mouth()).toBe(1)
    store.repeatMode = 'one'
    player.onEnded()
    expect(store.currentTime).toBe(0)
    await nextTick()
    expect(mouth()).toBe(0)
    expect(fetchTrack).toHaveBeenCalledOnce()
  })
})
