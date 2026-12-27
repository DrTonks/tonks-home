import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useMusicStore } from '@/stores/music'
import { getMusicList } from '@/api/music'
import { isUploadedAiCover, performancesFor } from './performances'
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

it('estimates only the selected recording and lets real metadata take precedence', async () => {
  const store = useMusicStore()
  const upload = { ...other, versionOf: song.filename, durationSeconds: 88.4 }
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [song, upload] })
  await store.fetchList()
  expect(store.durationText()).toBe('--:--')
  store.selectPerformance(song.filename, 'upload:' + upload.filename)
  expect(store.durationText()).toBe('1:28')
  expect(store.duration).toBe(0)
  store.selectPerformance(song.filename, 'nichika')
  expect(store.durationText()).toBe('3:54')
  store.duration = 235.1
  expect(store.durationText()).toBe('3:55')
  expect(store.durationText({ ...other, durationSeconds: -1 })).toBe('--:--')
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
  expect(store.currentSong?.artist).toBe('七草日花')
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

it('uses upload metadata and keeps the legacy 单车 label only when metadata is absent', () => {
  expect(isUploadedAiCover({ filename: 'new.mp3', isAiCover: true })).toBe(true)
  expect(isUploadedAiCover({ filename: 'new.mp3' })).toBe(false)
  expect(isUploadedAiCover({ filename: '-_b3b6a9cd.mp3' })).toBe(true)
  expect(isUploadedAiCover({ filename: '-_b3b6a9cd.mp3', isAiCover: false })).toBe(false)
})

it('groups uploaded recordings and retains their own stream and timeline after refresh', async () => {
  const store = useMusicStore()
  const alt = { ...other, versionOf: other.filename, filename: 'take.mp3', artist: '七草日花', hasLyrics: false }
  const second = { ...alt, filename: 'second.mp3', artist: 'Other' }
  const list = (music: import('@/api/music').MusicFile[]) => vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music })
  list([other, alt, second])
  await store.fetchList()
  expect(store.songs).toHaveLength(1)
  store.selectPerformance(other.filename, 'upload:second.mp3')
  expect(store.firstAlternateTitle).toBe(other.title)
  expect(store.nichikaSource).toBeNull()
  store.selectPerformance(other.filename, 'upload:take.mp3')
  expect(store.nichikaSource).toBe('alternate')
  expect(store.currentSong).toEqual(alt)
  expect(store.currentStreamUrl).toBe('/music/take.mp3')
  list([song, other, alt])
  await store.fetchList()
  expect(store.currentIndex).toBe(1)
  expect(store.currentSong).toEqual(alt)
  list([other])
  await store.fetchList()
  expect(store.currentSong).toEqual(other)
})

it('switches between the two Nichika mixes without sharing their audio or lip tracks', () => {
  const xiaoban = { ...song, filename: 'xiaoban_de7cfddb.mp3', artist: '陈粒', title: '小半' }
  const store = useMusicStore()
  store.songs = [song, xiaoban]
  const urls = new Set<string>()
  for (const original of store.songs) {
    const takes = store.performancesFor(original.filename)
    expect(takes).toHaveLength(1)
    const take = takes[0]!
    expect(take).toMatchObject({ id: 'nichika', artist: '七草日花', isAiCover: true })
    expect(take.mouthUrl).toBe(take.audioUrl.replace(/\.mp3$/, '.bin'))
    urls.add(take.audioUrl)
    store.selectPerformance(original.filename, take.id)
    expect(store.currentStreamUrl).toBe(take.audioUrl)
    expect(store.currentSong?.lipSyncVersion).toBe(take.mouthUrl)
    expect(store.currentSong?.filename).toBe(original.filename)
    store.selectPerformance(original.filename, undefined)
    expect(store.currentSong).toEqual(original)
  }
  expect(urls.size).toBe(2)
})
