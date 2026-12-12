import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, isReadonly, nextTick, reactive, ref, shallowRef } from 'vue'
import { usePetLyrics } from './usePetLyrics'
import type { PetState, Singing } from './state'
import type { SpeechBubbleApi } from './useSpeechBubble'

const getLyrics = vi.hoisted(() => vi.fn<(filename: string) => Promise<string>>())
vi.mock('@/api/music', () => ({ getLyrics }))
vi.mock('@/stores/music', () => ({ useMusicStore: () => store }))
vi.mock('@/composables/useAudioAnalyzer', () => ({ useAudioAnalyzer: () => ({ audioEl }) }))

const store = reactive({
  isPlaying: true, currentTime: 0,
  currentSong: { filename: 'a.mp3', hasLyrics: true },
})
const audioEl = shallowRef<HTMLAudioElement | null>(null)
const lrc = '[00:01]一\n[00:23]二\n[00:36]三\n[01:00]四'
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  audioEl.value = null
  getLyrics.mockReset()
})

async function mount(text = lrc, hasLyrics = true) {
  const media = Object.assign(new EventTarget(), {
    currentTime: 0, paused: false, ended: false, seeking: false, readyState: 4, duration: 80,
  })
  audioEl.value = media as HTMLAudioElement
  store.isPlaying = true
  store.currentTime = 0
  store.currentSong = { filename: 'a.mp3', hasLyrics }
  getLyrics.mockResolvedValue(text)
  const singingState = ref<Singing | null>('singing-1')
  const state = { singingState, rageActive: ref(false) } as PetState
  const bubble = { showNotes: vi.fn(), showLyric: vi.fn(), hide: vi.fn(), isMusicMode: () => true }
  const scope = effectScope()
  dispose = () => scope.stop()
  const output = scope.run(() => usePetLyrics(state, bubble as unknown as SpeechBubbleApi))!
  const time = async (t: number) => {
    media.currentTime = store.currentTime = t
    await nextTick()
  }
  await nextTick()
  return { ...output, media, time, bubble, singingState, state }
}

describe('pet lyric gaps', () => {
  it('shares the lyric clock, skips the opening, and reserves time to turn back', async () => {
    const { time, interlude, canStartInterlude, bubble, singingState, media } = await mount()
    expect(isReadonly(interlude)).toBe(true)
    for (const t of [0, 10, 20, 23, 29.99]) {
      await time(t)
      expect(interlude.value).toBeNull()
    }
    expect(bubble.showLyric).toHaveBeenLastCalledWith('二', '')
    await time(30)
    expect(interlude.value).toBe('a.mp3:36')
    expect(bubble.hide).toHaveBeenCalled()
    await time(31.5)
    expect(canStartInterlude()).toBe(true)
    media.currentTime = 31.51 // Recheck against the player even before the next timeupdate.
    expect(canStartInterlude()).toBe(false)
    singingState.value = 'singing-2'
    await time(34.5)
    expect(interlude.value).toBe('a.mp3:36')
    await time(34.51)
    expect(interlude.value).toBeNull()
    await time(36)
    expect(bubble.showLyric).toHaveBeenLastCalledWith('三', '')
    await time(44)
    expect(interlude.value).toBe('a.mp3:60')
    await time(70)
    expect(interlude.value).toBeNull()
    expect(getLyrics).toHaveBeenCalledTimes(1)
    expect(singingState.value).toBe('singing-2')
  })

  it('requires 20 elapsed seconds, two distinct lines and six blank seconds', async () => {
    const { time, interlude } = await mount('[00:01]A\n[00:05]B\n[00:30.001]C\n[00:43]D\n[00:56]E')
    await time(19.999)
    expect(interlude.value).toBeNull()
    await time(20)
    expect(interlude.value).toBe('a.mp3:30.001')
    await time(37.1) // only 5.999 s of silence
    expect(interlude.value).toBeNull()
    await time(50)
    expect(interlude.value).toBe('a.mp3:56')
  })

  it('avoids a late start, then considers the true seek landing without a new lyric fetch', async () => {
    const { time, interlude, media, singingState } = await mount()
    await time(32)
    expect(interlude.value).toBeNull()
    await time(44)
    expect(interlude.value).toBeTruthy()
    media.seeking = true
    media.dispatchEvent(new Event('seeking'))
    expect(interlude.value).toBeNull()
    await time(30.5)
    expect(interlude.value).toBeNull()
    media.seeking = false
    media.dispatchEvent(new Event('seeked'))
    expect(interlude.value).toBe('a.mp3:36')
    media.paused = true
    media.dispatchEvent(new Event('pause'))
    expect(interlude.value).toBeNull()
    singingState.value = null
    store.isPlaying = false
    await nextTick()
    media.paused = false
    store.isPlaying = true
    singingState.value = 'singing-1'
    await nextTick()
    expect(interlude.value).toBe('a.mp3:36')
    expect(getLyrics).toHaveBeenCalledTimes(1)
    dispose?.()
    media.dispatchEvent(new Event('playing'))
    expect(interlude.value).toBeNull()
  })

  it('does not treat instrumental tracks as a single long break', async () => {
    const { time, interlude } = await mount('', false)
    await time(30)
    expect(interlude.value).toBeNull()
    expect(getLyrics).not.toHaveBeenCalled()
  })

  it('ignores late lyrics after A → B → A and after disposal', async () => {
    let resolve!: (text: string) => void
    getLyrics.mockReturnValueOnce(new Promise(r => { resolve = r }))
    const { time, interlude, bubble } = await mount()
    await time(30)
    store.currentSong.filename = 'b.mp3'
    await nextTick()
    await nextTick()
    expect(interlude.value).toBe('b.mp3:36')
    store.currentSong.filename = 'a.mp3'
    await nextTick()
    await nextTick()
    expect(interlude.value).toBe('a.mp3:36')
    resolve('[00:30]旧响应')
    await nextTick()
    expect(interlude.value).toBe('a.mp3:36')
    getLyrics.mockReturnValueOnce(new Promise(r => { resolve = r }))
    store.currentSong.filename = 'c.mp3'
    await nextTick()
    expect(interlude.value).toBeNull()
    dispose?.()
    resolve('[00:30]卸载后')
    await nextTick()
    expect(bubble.showLyric).not.toHaveBeenCalled()
  })
})
