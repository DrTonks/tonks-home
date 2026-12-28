import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, effectScope, nextTick, ref, shallowRef, ssrContextKey } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { replaceMusicAudio, deleteMusic, getLyrics, getMusicList, uploadMusic, uploadMusicCover, type MusicFile } from '@/api/music'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import { useLive2DSinging } from '../layout/pet/live2d/useLive2DSinging'
import { useSongGuest } from '../layout/pet/useSongGuest'
import { useSpineSinging } from '../layout/pet/useSpineSinging'
import { useSpeechBubble } from '../layout/pet/useSpeechBubble'
import MusicControls from './MusicControls.vue'
import type { useMusicSession } from './useMusicSession'

vi.mock('@/api/music', async original => ({
  ...await original<typeof import('@/api/music')>(), getLyrics: vi.fn(), deleteMusic: vi.fn(), getMusicList: vi.fn(),
  uploadMusic: vi.fn(), uploadMusicCover: vi.fn(), replaceMusicAudio: vi.fn(),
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
  media.readyState = 4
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

it('refreshes a worker-published alternate once without restarting the current recording', async () => {
  const store = useMusicStore()
  const original = { ...store.songs[0]! }
  const alternate = { ...original, filename: 'take.mp3', versionOf: original.filename }
  store.versions = [alternate]
  store.selectPerformance(original.filename, 'upload:take.mp3')
  const stream = store.currentStreamUrl
  const job = { filename: alternate.filename, status: 'active', version: 'score-a' }
  const scored = { ...alternate, lyricsVersion: job.version, lipSyncVersion: job.version }
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [original, scored] })
  await store.syncCalibrations([job])
  expect(store.currentSong?.lyricsVersion).toBe(job.version)
  expect(store.currentSong?.lipSyncVersion).toBe(job.version)
  expect(store.currentStreamUrl).toBe(stream)
  expect(store.currentTime).toBe(3)
  expect(store.isPlaying).toBe(true)
  await store.syncCalibrations([job])
  expect(getMusicList).toHaveBeenCalledTimes(1)
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [original, alternate] })
  await store.syncCalibrations([{ ...job, status: 'disabled' }])
  expect(getMusicList).toHaveBeenCalledTimes(2)
  expect(store.currentSong?.lyricsVersion).toBeUndefined()
  expect(store.currentSong?.lipSyncVersion).toBe('v1')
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

it('uses the visible take for both covers and only edits the file that owns it', async () => {
  const store = useMusicStore()
  const original = { filename: 'ECLIPSE_4a41e344.mp3', title: 'Original', artist: 'A', hasCover: true, coverVersion: 1 }
  const upload = { ...original, filename: 'alternate.mp3', versionOf: original.filename, coverVersion: 2 }
  vi.mocked(getMusicList).mockResolvedValue({ success: true, music: [original, upload] })
  await store.fetchList()
  const select = (id?: string) => {
    store.selectPerformance(original.filename, id)
    const cover = store.coverFor(original)
    expect(store.currentCover).toBe(cover.url ?? '')
    return cover
  }
  expect(select()).toEqual({ url: '/music/cover/ECLIPSE_4a41e344.mp3?v=1', filename: original.filename })
  const take = store.performancesFor(original.filename)[0]!
  expect(select(take.id)).toEqual({ url: take.coverUrl, filename: upload.filename })
  vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music: [original, { ...upload, coverVersion: 12 }] })
  await store.fetchList()
  expect(store.currentCover).toBe('/music/cover/alternate.mp3?v=12')
  await store.fetchList()
  expect(select('upload:alternate.mp3')).toEqual({ url: '/music/cover/alternate.mp3?v=2', filename: upload.filename })
  vi.mocked(getMusicList).mockResolvedValue({ success: true, music: [original, { ...upload, hasCover: false }] })
  await store.fetchList()
  expect(store.currentCover).toBe('')
  expect(store.coverFor(original).filename).toBe(upload.filename)
  expect(select().filename).toBe(original.filename)
})

async function sing() {
  usePetEnvStore().activePetType = 'live2d'
  let render!: () => void
  let mouth = -1
  const spawnNotes = vi.fn()
  const internalModel = {
    on(_: string, fn: () => void) { render = fn }, off() {},
    coreModel: { setParameterValueById(id: string, value: number) {
      if (id === 'ParamMouthOpenY') mouth = value
    } },
  }
  const bubble = useSpeechBubble()
  const singing = scope.run(() => useLive2DSinging(
    shallowRef({ internalModel }), bubble, ref(false), vi.fn(), vi.fn(), spawnNotes,
  ))!
  await singing.startSinging()
  await vi.advanceTimersByTimeAsync(0)
  return { store: useMusicStore(), bubble, singing, spawnNotes, mouth: () => { render(); return mouth } }
}

describe('Live2D as a listener', () => {
  it('withdraws the microphone and lyrics, then resumes even when the signal stays high', async () => {
    const filename = 'ECLIPSE_4a41e344.mp3'
    useMusicStore().songs[0]!.filename = filename
    useMusicStore().versions = [{ filename: 'cover.mp3', versionOf: filename, title: 'Eclipse', artist: '七草日花', isAiCover: true, hasLyrics: true, hasCover: true, lipSyncVersion: 'voice-1', durationSeconds: 234.81 }]
    usePetEnvStore().activePetType = 'live2d'
    const { greeting } = scope.run(useSongGuest)!
    const { singing, bubble, spawnNotes, store } = await sing()
    expect(greeting.value).toBeTruthy()
    expect(singing.isSinging.value).toBe(true)
    expect(bubble.original.value).toBe('First')
    store.selectPerformance(filename, 'upload:cover.mp3')
    await nextTick()
    expect(singing.isSinging.value).toBe(false)
    expect(bubble.visible.value).toBe(false)
    expect(spawnNotes).toHaveBeenCalled()
    const beforePause = spawnNotes.mock.calls.length
    store.isPlaying = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(spawnNotes).toHaveBeenCalledTimes(beforePause)
    store.isPlaying = true
    await nextTick()
    expect(singing.isSinging.value).toBe(false)
    expect(fetchTrack).toHaveBeenCalledOnce()
    store.selectPerformance(filename, undefined)
    await nextTick()
    expect(singing.isSinging.value).toBe(true)
  })

  it('keeps a newly loaded model silent and drops the note timer on disposal', async () => {
    const filename = 'ECLIPSE_4a41e344.mp3'
    const music = useMusicStore()
    music.songs[0]!.filename = filename
    music.versions = [{ filename: 'cover.mp3', versionOf: filename, title: 'Eclipse', artist: '七草日花', isAiCover: true, hasLyrics: true, hasCover: true, lipSyncVersion: 'voice-1', durationSeconds: 234.81 }]
    music.selectPerformance(filename, 'upload:cover.mp3')
    const { singing, spawnNotes } = await sing()
    expect(singing.isSinging.value).toBe(false)
    expect(getLyrics).not.toHaveBeenCalled()
    expect(fetchTrack).not.toHaveBeenCalled()
    expect(spawnNotes).toHaveBeenCalled()
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})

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
  const audio = Object.assign(media, {
    src: useMusicStore().currentStreamUrl, duration: 240, preload: 'none', readyState: 4,
    getAttribute() { return this.src },
    removeAttribute() { this.src = '' },
    load: vi.fn(() => { media.currentTime = 0; media.readyState = 0 }),
    play: vi.fn(async () => {}), pause: vi.fn(),
  })
  const { setupState } = vm.$ as unknown as { setupState: {
    audio: typeof audio
    media: ReturnType<typeof useMusicSession>
    seek: (event: { target: { value: string } }) => void
    onTimeUpdate: () => void
    onLoadedMetadata: () => void
    onMediaError: () => void
    onEnded: () => void
  } }
  setupState.audio = audio
  return setupState
}

describe('refreshing the list after an upload', () => {
  it.each(['offline', 'rejected'])('keeps a successful upload when the list is %s', async reason => {
    const store = useMusicStore()
    const result = { success: true, file: { filename: 'new.mp3', title: 'New', artist: 'A' } }
    vi.mocked(uploadMusic).mockResolvedValueOnce(result)
    if (reason === 'offline') vi.mocked(getMusicList).mockRejectedValueOnce(new Error('offline'))
    else vi.mocked(getMusicList).mockResolvedValueOnce({ success: false, music: [] })
    await expect(store.upload(new File([], 'new.mp3'))).resolves.toEqual(result)
    expect(store.playbackNotice).toContain('上传成功')
    expect(store.isPlaying).toBe(true)
    expect(store.currentSong?.filename).toBe('song.mp3')
    vi.advanceTimersByTime(5000)
    expect(store.playbackNotice).toBe('')
  })

  it('distinguishes cover upload failure from refresh failure', async () => {
    const store = useMusicStore()
    const file = new File([], 'art.png')
    vi.mocked(uploadMusicCover).mockRejectedValueOnce(new Error('upload failed'))
    await expect(store.uploadCover('song.mp3', file)).rejects.toThrow('upload failed')
    expect(getMusicList).not.toHaveBeenCalled()
    expect(store.playbackNotice).toBe('')
    vi.mocked(uploadMusicCover).mockResolvedValueOnce({ success: true })
    vi.mocked(getMusicList).mockRejectedValueOnce(new Error('offline'))
    await expect(store.uploadCover('song.mp3', file)).resolves.toEqual({ success: true })
    expect(store.playbackNotice).toContain('封面上传成功')
    store.playbackNotice = '歌曲加载失败'
    vi.advanceTimersByTime(5000)
    expect(store.playbackNotice).toBe('歌曲加载失败')
  })
})

describe('deleting a recording without losing playback', () => {
  const group = 'song.mp3'
  const a = { filename: group, artist: 'A', title: 'Song' }
  const b = { ...a, filename: 'b.mp3', artist: 'B', versionOf: group }
  const c = { ...a, filename: 'c.mp3', artist: 'C', versionOf: group }
  const promoted = { ...b, versionOf: undefined }
  const next = { ...a, filename: 'next.mp3' }
  function list(music: MusicFile[]) {
    vi.mocked(getMusicList).mockResolvedValueOnce({ success: true, music })
  }
  async function setup(choice?: string) {
    const store = useMusicStore()
    list([a, b, c, next])
    await store.fetchList()
    if (choice) store.selectPerformance(group, 'upload:' + choice)
    const { audio } = mountPlayer()
    audio.currentTime = store.currentTime = 34
    return { store, audio }
  }

  it.each([group, b.filename, c.filename])('replaces only the target while playing %s', async choice => {
    const { store, audio } = await setup(choice === group ? undefined : choice)
    const file = new File(['new'], 'new.mp3')
    const fresh = { ...b, filename: 'fresh.mp3' }
    vi.mocked(replaceMusicAudio).mockResolvedValueOnce({
      success: true, filename: fresh.filename, replaced: b.filename, music: [a, fresh, c, next],
    })
    await store.replaceAudio(b.filename, group, file)
    await nextTick()
    expect(store.currentSong?.filename).toBe(choice === b.filename ? fresh.filename : choice)
    expect(store.isPlaying).toBe(true)
    expect(audio.currentTime).toBe(34)
    expect(audio.load).toHaveBeenCalledTimes(choice === b.filename ? 1 : 0)
    const root = { ...a, filename: 'new-root.mp3' }
    vi.mocked(replaceMusicAudio).mockResolvedValueOnce({
      success: true, filename: root.filename, replaced: group,
      music: [root, { ...fresh, versionOf: root.filename }, { ...c, versionOf: root.filename }, next],
    })
    await store.replaceAudio(group, group, file)
    await nextTick()
    expect(store.originalSong?.filename).toBe(root.filename)
    expect(store.currentSong?.filename).toBe(choice === group ? root.filename : choice === b.filename ? fresh.filename : choice)
    expect(audio.load).toHaveBeenCalledTimes(choice === c.filename ? 0 : 1)
    expect(audio.currentTime).toBe(34)
  })

  it.each([
    [group, b.filename], [group, group], [b.filename, b.filename],
  ] as const)('follows an early list refresh replacing %s while playing %s', async (target, choice) => {
    const store = useMusicStore()
    const refresh = store.fetchList
    list([next, a, b])
    await refresh()
    if (choice !== group) store.selectPerformance(group, 'upload:' + choice)
    const { audio } = mountPlayer()
    audio.currentTime = store.currentTime = 34

    const root = target === group ? { ...a, filename: 'new.mp3', recordingId: group } : a
    const take = target === group ? { ...b, versionOf: root.filename } : { ...b, filename: 'new.mp3', recordingId: b.filename }
    const music = [next, root, take]
    function check() {
      expect(store.currentIndex).toBe(1)
      expect(store.currentSong?.filename).toBe(choice === group ? root.filename : take.filename)
      expect(store.isPlaying).toBe(true)
      expect(audio.currentTime).toBe(34)
      expect(audio.load).toHaveBeenCalledTimes(target === choice ? 1 : 0)
    }
    vi.mocked(replaceMusicAudio).mockImplementationOnce(async () => {
      list(music)
      await refresh()
      await nextTick()
      check()
      return { success: true, filename: 'new.mp3', replaced: target, music }
    })
    await store.replaceAudio(target, group, new File(['new'], 'new.mp3'))
    await nextTick()
    check()
  })

  it('keeps the selected stream on a rejected audio replacement', async () => {
    const { store, audio } = await setup(c.filename)
    vi.mocked(replaceMusicAudio).mockResolvedValueOnce({ success: false, code: 'conflict' } as Awaited<ReturnType<typeof replaceMusicAudio>>)
    await expect(store.replaceAudio(c.filename, group, new File([], 'new.mp3'))).rejects.toThrow('刷新')
    expect(store.currentSong?.filename).toBe(c.filename)
    expect(audio.load).not.toHaveBeenCalled()
  })

  it.each([group, b.filename, c.filename])('follows promotion before the delete response while playing %s', async choice => {
    const refresh = useMusicStore().fetchList
    const { store, audio } = await setup(choice === group ? undefined : choice)
    const music = [next, promoted, { ...c, versionOf: b.filename }]
    function check() {
      expect(store.currentIndex).toBe(1)
      expect(store.currentSong?.filename).toBe(choice === group ? b.filename : choice)
      expect(store.isPlaying).toBe(true)
      expect(audio.currentTime).toBe(34)
      expect(audio.load).toHaveBeenCalledTimes(choice === group ? 1 : 0)
    }
    vi.mocked(deleteMusic).mockImplementationOnce(async () => {
      list(music)
      await refresh()
      await nextTick()
      check()
      list(music)
      return { success: true, promoted: b.filename }
    })
    await store.remove(group, group)
    await nextTick()
    check()
  })

  it.each([group, b.filename, c.filename])('retains the clock after promoting B while playing %s', async choice => {
    const { store, audio } = await setup(choice === group ? undefined : choice)
    list([promoted, { ...c, versionOf: b.filename }, next])
    vi.mocked(deleteMusic).mockResolvedValue({ success: true, promoted: b.filename })
    await store.remove(group, group)
    await nextTick()
    expect(store.currentIndex).toBe(0)
    expect(store.originalSong?.filename).toBe(b.filename)
    expect(store.currentSong?.filename).toBe(choice === group ? b.filename : choice)
    expect(store.performancesFor(b.filename).map(t => t.upload?.filename)).toEqual([c.filename])
    expect(audio.load).toHaveBeenCalledTimes(choice === group ? 1 : 0)
    expect(audio.currentTime).toBe(34)
    expect(store.isPlaying).toBe(true)
  })

  it.each([group, c.filename])('follows a newly uploaded replacement while playing %s', async choice => {
    const { store, audio } = await setup(choice === group ? undefined : choice)
    const replacement = { ...a, filename: 'new.mp3', artist: 'New' }
    list([next, replacement, { ...c, versionOf: replacement.filename }])
    vi.mocked(deleteMusic).mockResolvedValueOnce({ success: true, promoted: replacement.filename })
    await store.remove(group, group)
    await nextTick()
    expect(store.currentIndex).toBe(1)
    expect(store.originalSong?.filename).toBe(replacement.filename)
    expect(store.currentSong?.filename).toBe(choice === group ? replacement.filename : choice)
    expect(audio.load).toHaveBeenCalledTimes(choice === group ? 1 : 0)
    expect(audio.currentTime).toBe(34)
    expect(store.isPlaying).toBe(true)
  })

  it('keeps a different song selected while resolving an unknown promotion', async () => {
    const { store, audio } = await setup()
    store.play(1)
    await nextTick()
    audio.currentTime = store.currentTime = 12
    const replacement = { ...a, filename: 'new.mp3', artist: 'New' }
    list([next, replacement])
    vi.mocked(deleteMusic).mockResolvedValueOnce({ success: true, promoted: replacement.filename })
    await store.remove(group, group)
    await nextTick()
    expect(store.currentSong?.filename).toBe(next.filename)
    expect(audio.currentTime).toBe(12)
    expect(store.isPlaying).toBe(true)
  })

  it('falls back to the original at the same paused time even when refreshing fails', async () => {
    const { store, audio } = await setup(c.filename)
    store.isPlaying = false
    vi.mocked(deleteMusic).mockResolvedValue({ success: true })
    vi.mocked(getMusicList).mockRejectedValueOnce(new Error('offline'))
    await store.remove(c.filename, group)
    await nextTick()
    expect(deleteMusic).toHaveBeenCalledWith(c.filename, group)
    expect(store.currentSong?.filename).toBe(group)
    expect(store.performancesFor(group)).toHaveLength(1)
    expect(audio.currentTime).toBe(34)
    expect(store.isPlaying).toBe(false)
  })

  it('keeps all versions on authorization failure and refuses unrelated filenames', async () => {
    const { store, audio } = await setup(b.filename)
    await expect(store.remove(next.filename, group)).rejects.toThrow()
    expect(deleteMusic).not.toHaveBeenCalled()
    vi.mocked(deleteMusic).mockResolvedValueOnce({ success: false, code: 'not authorized' })
    await expect(store.remove(b.filename, group)).rejects.toThrow('重新登录')
    expect(store.currentSong?.filename).toBe(b.filename)
    expect(store.performancesFor(group)).toHaveLength(2)
    expect(audio.load).not.toHaveBeenCalled()
  })

  it('reconciles another admin’s removal without reviving a deleted take', async () => {
    const { store } = await setup(c.filename)
    list([promoted, next])
    vi.mocked(deleteMusic).mockResolvedValue({ success: true, promoted: b.filename })
    await store.remove(group, group)
    await nextTick()
    expect(store.currentSong?.filename).toBe(b.filename)
    expect(store.performancesFor(b.filename)).toHaveLength(0)
  })
})

describe('switching performances on the current audio element', () => {
  const filename = 'ECLIPSE_4a41e344.mp3'
  function setup() {
    const store = useMusicStore()
    store.songs[0] = { filename, artist: 'Aimer', title: 'Eclipse', hasLyrics: true }
    store.versions = [{ filename: 'cover.mp3', versionOf: filename, title: 'Eclipse', artist: '七草日花', isAiCover: true, hasLyrics: true, hasCover: true, lipSyncVersion: 'voice-1', durationSeconds: 234.81 }]
    const player = mountPlayer()
    const { audio } = player
    player.onLoadedMetadata()
    const original = store.currentStreamUrl
    async function select(id?: string) {
      store.selectPerformance(filename, id)
      await nextTick()
    }
    function metadata(duration = 240) {
      // Simulate a browser that ignores currentTime until metadata is loaded.
      audio.currentTime = 0
      audio.readyState = 1
      audio.duration = duration
      player.onLoadedMetadata()
    }
    return { player, audio, store, original, select, metadata }
  }

  it('publishes only after playback and follows lock-screen commands, metadata and calls', async () => {
    const actions = new Map<MediaSessionAction, MediaSessionActionHandler>()
    const session = {
      metadata: null as MediaMetadata | null,
      playbackState: 'none' as MediaSessionPlaybackState,
      setActionHandler(action: MediaSessionAction, fn: MediaSessionActionHandler | null) {
        if (fn) actions.set(action, fn)
        else actions.delete(action)
      },
      setPositionState: vi.fn(),
    }
    Object.assign(document, { baseURI: 'https://example.org/' })
    vi.stubGlobal('navigator', { mediaSession: session })
    vi.stubGlobal('MediaMetadata', class { constructor(value: MediaMetadataInit) { Object.assign(this, value) } })
    const { player, audio, store, metadata, select } = setup()
    const run = (action: MediaSessionAction, args: Partial<MediaSessionActionDetails> = {}) =>
      actions.get(action)!({ action, ...args })
    expect(actions.size).toBe(0)
    player.media.playing()
    expect(session.metadata?.artist).toBe('Aimer')
    expect(session.playbackState).toBe('playing')
    run('seekto', { seekTime: 56 })
    run('seekforward', { seekOffset: 7 })
    run('seekbackward')
    expect(store.currentTime).toBe(53)
    run('seekto', { seekTime: 333 })
    expect(store.currentTime).toBe(240)
    expect(session.setPositionState).toHaveBeenLastCalledWith(expect.objectContaining({ position: 240 }))
    run('pause')
    await nextTick()
    expect(store.isPlaying).toBe(false)
    await select('upload:cover.mp3')
    expect(store.duration).toBe(0)
    expect(session.metadata?.artist).toBe('七草日花 · AI')
    expect(session.metadata?.artwork[0]?.src).toContain('/music/cover/cover.mp3')
    run('seekto', { seekTime: 6 })
    expect(store.currentTime).toBe(240)
    metadata(234)
    expect(store.currentTime).toBe(234)
    store.songs.push({ filename: 'other.mp3', title: 'Other', artist: 'B' })
    store.phoneActive = true
    run('play')
    run('nexttrack')
    run('seekto', { seekTime: 12 })
    expect([store.currentIndex, store.currentTime, store.isPlaying]).toEqual([0, 234, false])
    store.isPlaying = true // The call has taken focus while the audio element is still playing.
    run('pause')
    expect(store.cancelResume).toBe(true)
    expect(store.isPlaying).toBe(false)
    store.phoneActive = false
    run('play')
    expect(store.isPlaying).toBe(true)
    run('nexttrack')
    await nextTick()
    expect(session.metadata?.title).toBe('Other')
    run('previoustrack')
    await nextTick()
    expect(audio.src).toBe(store.currentStreamUrl)
    expect(session.metadata?.title).toBe('Eclipse')
    store.stop()
    await nextTick()
    expect(session.metadata).toBeNull()
    expect(actions.size).toBe(0)
    expect(session.playbackState).toBe('none')
  })

  it('isolates unsupported media actions and releases the rest on unmount', () => {
    const session = {
      setActionHandler: vi.fn((action: string) => {
        if (action === 'nexttrack') throw new Error('not available')
      }),
      setPositionState() { throw new Error('unavailable') },
    }
    vi.stubGlobal('navigator', { mediaSession: session })
    const { player } = setup()
    player.media.playing()
    expect(session.setActionHandler).toHaveBeenCalledWith('seekto', expect.any(Function))
    unmount!()
    unmount = undefined
    expect(session.setActionHandler).toHaveBeenCalledWith('seekto', null)
    expect(session.setActionHandler).not.toHaveBeenCalledWith('nexttrack', null)
  })

  it('loads the new recording’s own lyrics once and keeps them on reselect', async () => {
    const { audio, store, select, metadata } = setup()
    usePetEnvStore().activePetType = 'nichika'
    const { greeting } = scope.run(useSongGuest)!
    const bubble = useSpeechBubble()
    scope.run(() => useSpineSinging(bubble, () => false))
    await vi.advanceTimersByTimeAsync(7600)
    expect(bubble.original.value).toBe('First')
    await select('upload:cover.mp3')
    metadata()
    expect(greeting.value).toBe('')
    await nextTick()
    const line = bubble.revision.value
    expect(bubble.original.value).toBe('First')
    const picked = store.singerSelection
    await select('upload:cover.mp3')
    expect(store.singerSelection).toBe(picked)
    expect(audio.load).toHaveBeenCalledOnce()
    expect(audio.currentTime).toBe(3)
    expect(greeting.value).toBe('')
    expect(bubble.revision.value).toBe(line)
    expect(getLyrics).toHaveBeenCalledTimes(2)
    expect(vi.mocked(getLyrics).mock.calls[1]?.[0]).toBe('cover.mp3')
  })

  it('keeps exact native time and a paused player, including a newer scrub before metadata', async () => {
    const { store, audio, player, original, select, metadata } = setup()
    store.isPlaying = false
    await nextTick()
    audio.currentTime = 52.75
    await select('upload:cover.mp3')
    expect(audio.src).not.toBe(original)
    expect(audio.src).toBe(store.currentStreamUrl)
    expect(audio.preload).toBe('metadata')
    // Keep the exact seek target, but don't enable seeking against the previous recording's length.
    expect([store.duration, store.currentTime]).toEqual([0, 52.75])
    expect(store.durationText()).toBe('3:54')
    audio.currentTime = 0
    player.onTimeUpdate()
    expect(store.currentTime).toBe(52.75)
    player.seek({ target: { value: '88.5' } })
    metadata()
    expect([store.currentTime, audio.currentTime]).toEqual([88.5, 88.5])
    await select()
    metadata(88.35)
    expect(audio.src).toBe(original)
    expect([store.currentTime, audio.currentTime]).toEqual([88.35, 88.35])
    expect(audio.play).not.toHaveBeenCalled()
    expect(store.isPlaying).toBe(false)
  })

  it('preserves progress across rapid changes and ignores a superseded play rejection', async () => {
    const { store, audio, select, metadata } = setup()
    let fail!: (error: Error) => void
    audio.play.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
    audio.currentTime = 73.5
    await select('upload:cover.mp3')
    audio.currentTime = 0
    await select()
    await select('upload:cover.mp3')
    fail(new DOMException('Old load failed', 'NotSupportedError'))
    await nextTick()
    metadata()
    expect(store.currentPerformance?.id).toBe('upload:cover.mp3')
    expect([store.currentTime, audio.currentTime]).toEqual([73.5, 73.5])
    expect(store.isPlaying).toBe(true)
    expect(audio.play).toHaveBeenCalledTimes(3)
    expect(store.playbackNotice).toBe('')
  })

  it('restores the original once on error, preserving time and showing brief feedback', async () => {
    const { store, audio, player, original, select, metadata } = setup()
    audio.currentTime = 38
    await select('upload:cover.mp3')
    audio.currentTime = 0
    player.onMediaError()
    await nextTick()
    metadata()
    expect(audio.src).toBe(original)
    expect(audio.currentTime).toBe(38)
    expect(store.isPlaying).toBe(true)
    expect(store.playbackNotice).toContain('原版')
    await vi.advanceTimersByTimeAsync(3100)
    expect(store.playbackNotice).toBe('')
    player.onMediaError()
    await nextTick()
    expect(store.isPlaying).toBe(false)
    expect(audio.load).toHaveBeenCalledTimes(2)
  })

  it('does not confuse autoplay policy with a failed stream', async () => {
    const { store, audio, select } = setup()
    audio.play.mockRejectedValueOnce(new DOMException('User gesture required', 'NotAllowedError'))
    await select('upload:cover.mp3')
    await nextTick()
    expect(store.isPlaying).toBe(false)
    expect(store.currentPerformance?.id).toBe('upload:cover.mp3')
    expect(store.playbackNotice).toBe('')
  })

  it('actually restarts a one-track list and stops if a replay fails', async () => {
    const { store, audio, player, select, metadata } = setup()
    await select('upload:cover.mp3')
    metadata()
    audio.currentTime = 240
    audio.play.mockClear()
    player.onEnded()
    expect(audio.currentTime).toBe(0)
    expect(audio.play).toHaveBeenCalledOnce()
    expect(store.isPlaying).toBe(true)
    audio.play.mockRejectedValueOnce(new Error('playback blocked'))
    player.onEnded()
    await vi.advanceTimersByTimeAsync(0)
    expect(store.isPlaying).toBe(false)
  })

  it('drops pending progress on another song and leaves it alone on a reorder', async () => {
    const { store, audio, select, metadata } = setup()
    store.songs.push({ filename: 'other.mp3', title: 'Other', artist: 'Other' })
    await select('upload:cover.mp3')
    store.songs.reverse()
    store.currentIndex = 1
    await nextTick()
    expect(audio.load).toHaveBeenCalledOnce()
    store.next()
    await nextTick()
    expect(audio.preload).toBe('none')
    expect([store.duration, store.currentTime]).toEqual([0, 0])
    metadata()
    expect(audio.currentTime).toBe(0)
    expect(audio.src).toBe(store.getStreamUrl('other.mp3'))
  })
})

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
