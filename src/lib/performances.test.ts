import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useMusicStore } from '@/stores/music'
import { getMusicList } from '@/api/music'
import { isUploadedAiCover } from './performances'
import { requestMouthTrack } from './lip-sync'

vi.mock('@/api/music', async original => ({
  ...await original<typeof import('@/api/music')>(), getMusicList: vi.fn(),
}))

const song = { filename: 'ECLIPSE_4a41e344.mp3', title: 'Eclipse', artist: 'Aimer', hasLyrics: true }
const altFile = { ...song, versionOf: song.filename, filename: 'cover.mp3', artist: '七草日花', isAiCover: true, durationSeconds: 234.8, lipSyncVersion: 'approved' }
const other = { ...song, filename: 'reupload.mp3' }
beforeEach(() => {
  setActivePinia(createPinia())
  useMusicStore().songs = [song, other]
  useMusicStore().versions = [altFile]
})

it('estimates only the selected recording and lets real metadata take precedence', async () => {
  const store = useMusicStore()
  const upload = { ...other, versionOf: song.filename, durationSeconds: 88.4 }
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [song, upload, altFile] })
  await store.fetchList()
  expect(store.durationText()).toBe('--:--')
  store.selectPerformance(song.filename, 'upload:' + upload.filename)
  expect(store.durationText()).toBe('1:28')
  expect(store.duration).toBe(0)
  store.selectPerformance(song.filename, 'upload:cover.mp3')
  expect(store.durationText()).toBe('3:54')
  store.duration = 235.1
  expect(store.durationText()).toBe('3:55')
  expect(store.durationText({ ...other, durationSeconds: -1 })).toBe('--:--')
})

it('keeps recordings tied to the original including after reorder, never to a name or index', async () => {
  const store = useMusicStore()
  expect(store.firstAlternateTitle).toBe(song.title)
  store.selectPerformance(other.filename, 'upload:cover.mp3')
  store.selectPerformance(song.filename, 'unknown')
  expect(store.currentSong).toBeNull()
  store.selectPerformance(song.filename, 'upload:cover.mp3')
  expect(store.isPlaying).toBe(true)
  expect(store.songs[0]).toEqual(song)
  expect(store.currentSong?.filename).toBe(altFile.filename)
  expect(store.currentSong?.artist).toBe('七草日花')
  expect(store.firstAlternateTitle).toBeUndefined()
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [other, song, altFile] })
  await store.fetchList()
  expect(store.currentIndex).toBe(1)
  expect(store.currentPerformance?.id).toBe('upload:cover.mp3')
  store.next()
  expect(store.currentStreamUrl).toBe(store.getStreamUrl(other.filename))
  store.prev()
  expect(store.currentPerformance?.id).toBe('upload:cover.mp3')
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [other] })
  await store.fetchList()
  expect(store.performanceFor(song.filename)).toBeUndefined()
  expect(store.firstAlternateTitle).toBeUndefined()
})

it('only uses a registered mouth track for the matching song', () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 404 })
  vi.stubGlobal('fetch', fetcher)
  try {
    const store = useMusicStore()
    store.selectPerformance(song.filename, 'upload:cover.mp3')
    requestMouthTrack(store.currentSong!, vi.fn())()
    expect(fetcher.mock.calls[0]?.[0]).toBe('/music/lipsync/cover.mp3?v=approved')
    requestMouthTrack({ ...other, lipSyncVersion: 'https://outside.invalid' }, vi.fn())()
    expect(fetcher.mock.calls[1]?.[0]).toMatch(/^\/music\/lipsync\/reupload\.mp3\?v=/)
  } finally { vi.unstubAllGlobals() }
})

it('does not infer AI from a known filename', () => {
  expect(isUploadedAiCover({ filename: 'new.mp3', isAiCover: true })).toBe(true)
  expect(isUploadedAiCover({ filename: 'new.mp3' })).toBe(false)
  expect(isUploadedAiCover({ filename: '-_b3b6a9cd.mp3' })).toBe(false)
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

it('does not recreate deleted mixes when either original is refreshed', async () => {
  const store = useMusicStore()
  const xiaoban = { ...song, filename: 'xiaoban_de7cfddb.mp3', artist: '陈粒', title: '小半' }
  const take = { ...altFile, filename: 'cover2.mp3', versionOf: xiaoban.filename }
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [song, xiaoban, altFile, take] })
  await store.fetchList()
  store.selectPerformance(song.filename, 'upload:cover.mp3')
  expect(store.currentStreamUrl).toBe('/music/cover.mp3')
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [song, xiaoban, take] })
  await store.fetchList()
  expect(store.currentSong).toEqual(song)
  expect(store.performancesFor(song.filename)).toHaveLength(0)
  expect(store.firstAlternateTitle).toBe(xiaoban.title)
  store.selectPerformance(xiaoban.filename, 'upload:cover2.mp3')
  expect(store.currentStreamUrl).toBe('/music/cover2.mp3')
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [song, xiaoban] })
  await store.fetchList()
  expect(store.firstAlternateTitle).toBeUndefined()
  expect(store.currentSong).toEqual(xiaoban)
})
