import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useMusicStore } from '@/stores/music'
import { getMusicList } from '@/api/music'
import { performancesFor } from './performances'
import { requestMouthTrack } from './lip-sync'

vi.mock('@/api/music', async original => ({
  ...await original<typeof import('@/api/music')>(), getMusicList: vi.fn(),
}))

const song = { filename: 'ECLIPSE_4a41e344.mp3', title: 'Eclipse', artist: 'Aimer', hasLyrics: true }
const other = { ...song, filename: 'reupload.mp3' }
beforeEach(() => {
  setActivePinia(createPinia())
  useMusicStore().songs = [song, other]
})

it('keeps recordings tied to the original including after reorder, never to a name or index', async () => {
  const store = useMusicStore()
  expect(store.firstAlternateTitle).toBe(song.title)
  store.selectPerformance(other.filename, 'nichika')
  store.selectPerformance(song.filename, 'unknown')
  expect(store.currentSong).toBeNull()
  store.selectPerformance(song.filename, 'nichika')
  expect(store.isPlaying).toBe(true)
  expect(store.songs[0]).toEqual(song)
  expect(store.currentSong?.filename).toBe(song.filename)
  expect(store.currentSong?.artist).toContain('七草日花')
  expect(store.firstAlternateTitle).toBeUndefined()
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [other, song] })
  await store.fetchList()
  expect(store.currentIndex).toBe(1)
  expect(store.currentPerformance?.id).toBe('nichika')
  store.next()
  expect(store.currentStreamUrl).toBe(store.getStreamUrl(other.filename))
  store.prev()
  expect(store.currentPerformance?.id).toBe('nichika')
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [other] })
  await store.fetchList()
  expect(store.performanceFor(song.filename)).toBeUndefined()
  expect(store.firstAlternateTitle).toBeUndefined()
})

it('only uses a registered mouth track for the matching song', () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 404 })
  vi.stubGlobal('fetch', fetcher)
  try {
    const take = performancesFor(song.filename)[0]!
    const store = useMusicStore()
    store.selectPerformance(song.filename, take.id)
    requestMouthTrack(store.currentSong!, vi.fn())()
    expect(fetcher.mock.calls[0]?.[0]).toBe(take.mouthUrl)
    requestMouthTrack({ ...other, lipSyncVersion: take.mouthUrl }, vi.fn())()
    expect(fetcher.mock.calls[1]?.[0]).toMatch(/^\/music\/lipsync\/reupload\.mp3\?v=/)
  } finally { vi.unstubAllGlobals() }
})
