import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick } from 'vue'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { useSongGuest } from './useSongGuest'

const filename = 'ECLIPSE_4a41e344.mp3'
const hello = '......这首歌我也会唱哦！'
let scope: ReturnType<typeof effectScope>
beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  scope = effectScope()
})
afterEach(() => {
  scope.stop()
  useAudioAnalyzer().audioEl.value = null
  vi.useRealTimers()
})

function mount() {
  const store = useMusicStore()
  const env = usePetEnvStore()
  store.songs = [
    { filename, title: 'Eclipse', artist: 'Aimer' },
    { filename: 'another.mp3', title: 'Eclipse', artist: 'Aimer' },
  ]
  store.versions = [{ filename: 'cover.mp3', versionOf: filename, title: 'Eclipse', artist: '七草日花', isAiCover: true, hasLyrics: true, hasCover: true, lipSyncVersion: 'voice-1' }]
  store.currentIndex = 0
  const { guest, greeting } = scope.run(useSongGuest)!
  return { store, env, guest, greeting }
}

it('only offers a registered original once and keeps the original audio & resident selection', async () => {
  const { store, env, guest, greeting } = mount()
  expect(guest.value).toBe(false)
  store.play(1)
  await nextTick()
  expect(guest.value).toBe(false)
  store.play(0)
  await nextTick()
  expect(guest.value).toBe(true)
  expect(greeting.value).toBe(hello)
  expect(env.listeningToNichika).toBe(false)
  expect(env.activePetType).toBe('static')
  expect(store.currentPerformance).toBeUndefined()
  vi.advanceTimersByTime(7600)
  expect(guest.value).toBe(false)
  expect(env.listeningToNichika).toBe(false)
  store.togglePlay()
  await nextTick()
  store.togglePlay()
  await nextTick()
  expect(guest.value).toBe(false)
})

it.each(['expired', 'dismissed'])('keeps an offer closed (%s) when replacing the original audio', async state => {
  const { store, guest, greeting } = mount()
  store.play(0)
  await nextTick()
  expect(greeting.value).toBe(hello)
  if (state === 'expired') vi.advanceTimersByTime(7600)
  else store.selectPerformance(filename, undefined)
  await nextTick()
  expect(guest.value).toBe(false)
  store.songs[0] = { ...store.songs[0]!, filename: 'new.mp3', recordingId: filename }
  store.versions[0]!.versionOf = 'new.mp3'
  await nextTick()
  expect(guest.value).toBe(false)
  expect(greeting.value).toBe('')
  store.next()
  await nextTick()
  store.prev()
  await nextTick()
  expect(greeting.value).toBe(hello)
})

it('invites on a cross-track original pick, but respects dismissing the same offer', async () => {
  const { store, guest } = mount()
  store.play(1)
  await nextTick()
  store.selectPerformance(filename, undefined)
  await nextTick()
  expect(guest.value).toBe(true)
  store.selectPerformance(filename, undefined)
  await nextTick()
  expect(guest.value).toBe(false)
})

it('waits for play while paused, accepts a repeat pick, returns on resume and leaves at the end', async () => {
  const { store, guest, greeting } = mount()
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  expect(store.isPlaying).toBe(false)
  expect(guest.value).toBe(true)
  vi.advanceTimersByTime(11999)
  expect(greeting.value).toBe('')
  expect(guest.value).toBe(true)
  vi.advanceTimersByTime(1)
  expect(guest.value).toBe(false)
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  expect(greeting.value).toBe(hello)
  vi.advanceTimersByTime(12001)
  expect(guest.value).toBe(false)
  store.togglePlay()
  await nextTick()
  expect(greeting.value).toBe('')
  vi.advanceTimersByTime(180000)
  expect(guest.value).toBe(true)
  store.togglePlay()
  await nextTick()
  vi.advanceTimersByTime(12000)
  expect(guest.value).toBe(false)
  store.togglePlay()
  await nextTick()
  expect(guest.value).toBe(true)
  expect(greeting.value).toBe('')
  useAudioAnalyzer().audioEl.value = { ended: true } as HTMLAudioElement
  store.isPlaying = false
  await nextTick()
  expect(guest.value).toBe(false)
})

it('cancels the offer deadline on selection, yields to the original on rollback and leaves on next', async () => {
  const { store, env, guest } = mount()
  store.play(0)
  await nextTick()
  vi.advanceTimersByTime(6000)
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  vi.advanceTimersByTime(15000)
  expect(guest.value).toBe(true)
  store.selectPerformance(filename, undefined)
  await nextTick()
  expect(env.listeningToNichika).toBe(false)
  expect(guest.value).toBe(false)
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  store.next()
  await nextTick()
  expect(guest.value).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})

it('shares the greeting with resident Nichika and releases pending timers on collapse', async () => {
  const { store, env, guest, greeting } = mount()
  env.activePetType = 'nichika'
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  expect(guest.value).toBe(false)
  expect(greeting.value).toBe(hello)
  env.activePetType = 'live2d'
  expect(guest.value).toBe(true)
  scope.stop()
  expect(guest.value).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})

it('yields the initial invitation immediately when Nichika begins singing', async () => {
  const { store, guest, greeting } = mount()
  store.play(0)
  await nextTick()
  expect(greeting.value).toBe(hello)
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  expect(guest.value).toBe(true)
  expect(greeting.value).toBe('')
  expect(vi.getTimerCount()).toBe(0)
  store.togglePlay()
  await nextTick()
  expect(greeting.value).toBe('')
})

it('never reintroduces an active guest after the offer expires or the visitor changes singers again', async () => {
  const { store, guest, greeting } = mount()
  store.play(0)
  await nextTick()
  vi.advanceTimersByTime(7600)
  for (let pass = 0; pass < 2; pass++) {
    expect(guest.value).toBe(false)
    store.selectPerformance(filename, 'upload:cover.mp3')
    await nextTick()
    expect(guest.value).toBe(true)
    expect(greeting.value).toBe('')
    store.selectPerformance(filename, undefined)
    await nextTick()
  }
})

it('hands off the paused greeting on play', async () => {
  const { store, greeting } = mount()
  store.selectPerformance(filename, 'upload:cover.mp3')
  await nextTick()
  expect(greeting.value).toBe(hello)
  store.togglePlay()
  await nextTick()
  expect(greeting.value).toBe('')
})

it('clears the pending invitation when the guest becomes the resident singing along', async () => {
  const { store, env, guest, greeting } = mount()
  store.play(0)
  await nextTick()
  expect(greeting.value).toBe(hello)
  env.activePetType = 'nichika'
  await nextTick()
  expect(guest.value).toBe(false)
  expect(greeting.value).toBe('')
})

it('yields the opening greeting after seeking into a solo without greeting again on rewind', async () => {
  const { store, greeting, env } = mount()
  store.songs.push({ filename: 'lead.mp3', title: 'Solo', artist: '七草日花', hasLyrics: true })
  store.play(2)
  await nextTick()
  expect(greeting.value).toBe(hello)
  store.currentTime = 161
  await nextTick()
  expect(greeting.value).toBe('')
  expect(env.nichikaOnStage).toBe(true)
  store.currentTime = 1
  await nextTick()
  expect(greeting.value).toBe('')
})

it.each(['static', 'nichika'] as const)('greets an uploaded Nichika original once with %s resident', async resident => {
  const { store, env, greeting, guest } = mount()
  env.activePetType = resident
  const song = { filename: 'upload.mp3', title: '新曲', artist: ' 七草日花 ', hasLyrics: true }
  store.songs.push(song)
  store.play(2)
  await nextTick()
  expect(greeting.value).toBe(hello)
  expect(guest.value).toBe(resident !== 'nichika')
  expect(env.listeningToNichika).toBe(true)
  expect(store.currentSong).toEqual(song)
  expect(store.currentPerformance).toBeUndefined()
  expect(store.currentStreamUrl).toContain('upload.mp3')
  vi.advanceTimersByTime(15000)
  expect(greeting.value).toBe('')
  expect(env.nichikaOnStage).toBe(true)
  store.togglePlay()
  await nextTick()
  vi.advanceTimersByTime(12000)
  expect(env.nichikaOnStage).toBe(false)
  store.togglePlay()
  await nextTick()
  expect(env.nichikaOnStage).toBe(true)
  expect(greeting.value).toBe('')
  store.play(1)
  await nextTick()
  expect(env.nichikaOnStage).toBe(false)
  expect(env.listeningToNichika).toBe(false)
})

it('matches only the full artist and cancels stale invitations on metadata updates', async () => {
  const { store, guest, greeting } = mount()
  store.songs[1]!.title = '七草日花'
  store.songs[1]!.artist = '七草日花应援团'
  store.play(1)
  await nextTick()
  expect(guest.value).toBe(false)
  store.songs[1]!.artist = '七草日花'
  await nextTick()
  expect(greeting.value).toBe(hello)
  store.songs[1]!.artist = 'Aimer'
  await nextTick()
  expect(guest.value).toBe(false)
  expect(greeting.value).toBe('')
})

it('waits for play on first load, then greets again on returning from another track', async () => {
  const { store, env, guest, greeting } = mount()
  store.songs[0] = { filename: 'first.mp3', title: '新曲', artist: '七草日花' }
  await nextTick()
  vi.advanceTimersByTime(30000)
  expect(guest.value).toBe(false)
  expect(env.nichikaOnStage).toBe(false)
  expect(greeting.value).toBe('')
  store.togglePlay()
  await nextTick()
  expect(greeting.value).toBe(hello)
  store.next()
  await nextTick()
  expect(guest.value).toBe(false)
  store.togglePlay()
  await nextTick()
  store.prev()
  await nextTick()
  expect(guest.value).toBe(true)
  expect(greeting.value).toBe(hello)
  store.togglePlay()
  await nextTick()
  expect(greeting.value).toBe('')
})

it('withdraws an active offer when its alternate disappears without changing the current stream', async () => {
  const { store, env, greeting } = mount()
  store.play(0)
  await nextTick()
  expect(greeting.value).toBe(hello)
  store.versions = []
  await nextTick()
  expect(greeting.value).toBe('')
  expect(env.nichikaOnStage).toBe(false)
  expect(store.firstAlternateTitle).toBeUndefined()
  store.togglePlay()
  await nextTick()
  store.togglePlay()
  await nextTick()
  expect(greeting.value).toBe('')
})
