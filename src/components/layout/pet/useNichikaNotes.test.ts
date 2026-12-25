import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import type { LyricLine } from '@/lib/lrc'
import { useNichikaNotes } from './useNichikaNotes'

const music = reactive({ currentTime: 0, duet: false })
vi.mock('@/stores/music', () => ({ useMusicStore: () => music }))
const audio = { paused: false, seeking: false, ended: false, readyState: 4 }
const { audioEl } = useAudioAnalyzer()
const lyric = { time: 0, texts: ['唱词'] }
const line = ref<LyricLine | null>(null)
const visible = ref(true)
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  scope = effectScope()
  audioEl.value = audio as HTMLAudioElement
  Object.assign(music, { currentTime: 0, duet: false })
  Object.assign(audio, { paused: false, seeking: false, readyState: 4 })
  visible.value = true
  line.value = null
})
afterEach(() => {
  scope.stop()
  audioEl.value = null
  vi.useRealTimers()
})

async function advance(ms: number) {
  vi.advanceTimersByTime(ms)
  music.currentTime += ms / 1000
  await nextTick()
}

it('uses the player clock, slows down between lyrics and clears the portrait on suspension', async () => {
  const notes = scope.run(() => useNichikaNotes(() => visible.value, line, () => 1))!
  expect(notes.value).toHaveLength(1)
  await advance(2000)
  expect(notes.value).toHaveLength(1)
  line.value = lyric
  await advance(1000)
  expect(notes.value).toHaveLength(3)
  music.currentTime = 90
  await nextTick()
  expect(notes.value).toHaveLength(3)
  visible.value = false
  await nextTick()
  expect(notes.value).toHaveLength(0)
  visible.value = true
  await nextTick()
  expect(notes.value).toHaveLength(3)
  scope.stop()
  expect(vi.getTimerCount()).toBe(0)
})

it('waits for her own duet part and lets its last notes fade while the partner sings', async () => {
  music.duet = true
  const notes = scope.run(() => useNichikaNotes(() => visible.value, line, () => .5))!
  await advance(5000)
  expect(notes.value).toHaveLength(0)
  line.value = lyric
  await advance(250)
  expect(notes.value).toHaveLength(2)
  line.value = null
  await advance(500)
  expect(notes.value).toHaveLength(2)
  await advance(4000)
  expect(notes.value).toHaveLength(0)
})

it('does not emit during a seek, pause or buffer stall', async () => {
  audio.seeking = true
  const notes = scope.run(() => useNichikaNotes(() => visible.value, line, () => 0))!
  expect(notes.value).toHaveLength(0)
  Object.assign(audio, { seeking: false, paused: true })
  await advance(5000)
  expect(notes.value).toHaveLength(0)
  Object.assign(audio, { paused: false, readyState: 2 })
  await advance(5000)
  expect(notes.value).toHaveLength(0)
  audio.readyState = 4
  await advance(250)
  expect(notes.value).toHaveLength(1)
})
