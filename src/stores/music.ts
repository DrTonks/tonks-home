import { defineStore } from 'pinia'
import { ref, shallowRef, computed, watch } from 'vue'
import { isDuetArtist, parseDuetLrc, type Duet } from '@/lib/duet'
import { parseLRC, type LyricLine } from '@/lib/lrc'
import { formatTime } from '@/lib/utils'
import {
  getMusicList,
  getLyrics,
  uploadMusic,
  deleteMusic,
  replaceMusicAudio,
  reorderMusic,
  getMusicStreamUrl,
  getMusicCoverUrl,
  uploadMusicCover,
  type MusicFile,
} from '@/api/music'
import { isUploadedAiCover, type Performance } from '@/lib/performances'

export type ShuffleMode = 'off' | 'on'
export type RepeatMode = 'off' | 'all' | 'one'

export const useMusicStore = defineStore('music', () => {
  const songs = ref<MusicFile[]>([])
  const currentIndex = ref(-1)
  const slideDirection = ref<1 | -1>(1)
  const isPlaying = ref(false)
  const currentTime = ref(0) // 播放进度（秒），由 MusicControls 同步 —— 供 LRC 歌词等复用
  // Only decoded media can seek. List estimates are for display before playback.
  const duration = ref(0)
  const phoneActive = ref(false)
  const cancelResume = ref(false)
  const loading = ref(false)
  const shuffleMode = ref<ShuffleMode>('off')
  const repeatMode = ref<RepeatMode>('all')

  // Keep the queue keyed by the uploaded original. Changing singers never
  // duplicates a track. Uploads use their own stream, lyrics and mouth track.
  function uploadedCover(file: MusicFile) {
    return file.hasCover ? getMusicCoverUrl(file.filename) + '?v=' + (file.coverVersion ?? 0) : undefined
  }
  const versions = ref<MusicFile[]>([])
  const groups = computed(() => {
    const map = new Map<string, Performance[]>()
    for (const upload of versions.value) {
      const key = upload.versionOf
      if (!key) continue
      const group = map.get(key) ?? []
      group.push({
        id: 'upload:' + upload.filename, artist: upload.artist, upload,
        audioUrl: getMusicStreamUrl(upload.filename),
        isAiCover: upload.isAiCover === true,
        coverUrl: uploadedCover(upload),
      })
      map.set(key, group)
    }
    return map
  })
  function performancesFor(filename: string): readonly Performance[] {
    return groups.value.get(filename) ?? []
  }
  const choices = ref(new Map<string, string>())
  // Re-selecting a paused singer should also invite them back after a timeout.
  const singerSelection = ref(0)
  const playbackNotice = ref('')
  const originalSong = computed<MusicFile | null>(() =>
    currentIndex.value >= 0 && currentIndex.value < songs.value.length
      ? songs.value[currentIndex.value]
      : null,
  )

  function performanceFor(filename: string) {
    const id = choices.value.get(filename)
    return id ? performancesFor(filename).find(item => item.id === id) : undefined
  }

  function hasNichikaVersion(filename: string) {
    return performancesFor(filename).some(t => t.artist.trim() === '七草日花')
  }
  const firstAlternateTitle = computed(() =>
    songs.value.find(song => hasNichikaVersion(song.filename) &&
      performanceFor(song.filename)?.artist.trim() !== '七草日花')?.title,
  )
  const currentPerformance = computed(() =>
    originalSong.value ? performanceFor(originalSong.value.filename) : undefined,
  )
  // Artist metadata controls the stage independently of the AI cover label.
  const nichikaSource = computed(() => {
    if (currentPerformance.value) return currentPerformance.value.artist.trim() === '七草日花' ? 'alternate' : null
    return originalSong.value?.artist?.trim() === '七草日花' ? 'original' : null
  })
  const currentStreamUrl = computed(() =>
    currentPerformance.value?.audioUrl ??
      (originalSong.value ? getMusicStreamUrl(originalSong.value.filename) : ''),
  )
  const currentSong = computed(() => currentPerformance.value?.upload ?? originalSong.value)

  function coverFor(song: MusicFile) {
    const file = performanceFor(song.filename)?.upload ?? song
    return { filename: file.filename, url: uploadedCover(file) }
  }
  const currentCover = computed(() =>
    originalSong.value ? coverFor(originalSong.value).url ?? '' : '',
  )
  const currentAiCover = computed(() => currentPerformance.value?.isAiCover ??
    (!!currentSong.value && isUploadedAiCover(currentSong.value)))

  function displayedDuration(song: MusicFile | null = originalSong.value) {
    if (!song) return 0
    if (song.filename === originalSong.value?.filename && duration.value > 0) return duration.value
    const take = performanceFor(song.filename)
    const value = (take?.upload ?? song).durationSeconds
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
  }

  function durationText(song?: MusicFile) {
    const value = displayedDuration(song)
    return value ? formatTime(value) : '--:--'
  }

  // Only an actively played multi-artist take can invite the duo. Keep the
  // decoded score across pauses. Changing takes invalidates late responses.
  const stageEnabled = ref(true)
  const duetFile = computed(() => {
    if (!stageEnabled.value) return undefined
    const song = currentSong.value
    return song?.hasLyrics && isDuetArtist(song.artist) ? song.filename : undefined
  })
  const score = shallowRef<{ filename: string; parts: Duet | null; fallback?: LyricLine[] }>()
  const duet = computed(() => score.value?.filename === duetFile.value ? score.value?.parts : undefined)
  const duetPending = computed(() => !!duetFile.value && duet.value === undefined)
  // The score invites the guest for the song. The audio clock only cues the mic.
  const harmonyGuest = computed(() => isPlaying.value && !!duet.value?.harmony)
  // Keep the mic through short rests. Longer gaps return U to listening.
  const harmonyWindows = computed(() => {
    const windows: { start: number; end: number }[] = []
    for (const line of duet.value?.harmony?.lines ?? []) {
      const previous = windows[windows.length - 1]
      const end = line.end ?? line.time
      if (previous && line.time - previous.end <= 4) previous.end = end
      else windows.push({ start: line.time, end })
    }
    return windows
  })
  const harmonySinging = computed(() => harmonyGuest.value && harmonyWindows.value.some(
    cue => currentTime.value >= cue.start - 0.5 && currentTime.value < cue.end + 0.55,
  ))
  // Reuse the same HTTP response when a multi-artist upload has ordinary lyrics.
  const duetFallback = computed(() => duet.value === null ? score.value?.fallback : undefined)
  let pending: Promise<string> | undefined
  watch([duetFile, isPlaying], async ([filename, playing], [previous], cleanup) => {
    if (filename !== previous) {
      pending = undefined
      score.value = undefined
    }
    // Don't fetch on a paused selection. A fast pause/resume can reuse an
    // in-flight request; an empty response (offline) is retried on resume.
    if (!filename || !playing || score.value?.parts || score.value?.fallback?.length) return
    let cancelled = false
    cleanup(() => { cancelled = true })
    score.value = undefined
    const request = pending ?? getLyrics(filename)
    pending = request
    const raw = await request
    // Keep a paused success for resume. A stale failure must not evict a newer request.
    if (!raw && pending === request) pending = undefined
    if (cancelled) return
    pending = undefined
    const parts = parseDuetLrc(raw)
    score.value = { filename, parts, fallback: parts ? undefined : parseLRC(raw) }
  })

  function selectPerformance(filename: string, id: string | undefined) {
    const idx = songs.value.findIndex(song => song.filename === filename)
    if (idx < 0 || (id !== undefined && !performancesFor(filename).some(item => item.id === id))) return
    // Re-picking the playing take is a no-op. A paused pick can still
    // invite the guest back, and choosing the original dismisses the offer.
    if (idx === currentIndex.value && isPlaying.value && id && choices.value.get(filename) === id) return
    if (id === undefined) choices.value.delete(filename)
    else choices.value.set(filename, id)
    singerSelection.value++
    if (idx !== currentIndex.value) play(idx)
  }

  const isEmpty = computed(() => songs.value.length === 0)

  let promotion: { from: string; to: string } | undefined
  let listRequest = 0
  let refreshNoticeTimer: ReturnType<typeof setTimeout> | undefined
  function showRefreshNotice(message: string) {
    clearTimeout(refreshNoticeTimer)
    playbackNotice.value = message
    // The player shares this space with the singer switch.
    refreshNoticeTimer = setTimeout(() => {
      if (playbackNotice.value === message) playbackNotice.value = ''
    }, 5000)
  }

  function applyList(music: MusicFile[], renamed = promotion) {
    // A GET can see a replacement before the POST returns. Resolve both the
    // group and its selected take by recording ID against the old live list.
    const byRecording = new Map(music.map(song => [song.recordingId ?? song.filename, song]))
    function updated(song: MusicFile) {
      return byRecording.get(song.recordingId ?? song.filename) ??
        (renamed?.from === song.filename ? music.find(item => item.filename === renamed.to) : undefined)
    }
    function updatedGroup(song: MusicFile) {
      const original = updated(song)
      if (original) return original
      // A refresh can see a promotion before the delete response. A surviving
      // take identifies the new group even if another admin added its new head.
      for (const { upload } of performancesFor(song.filename)) {
        const survivor = updated(upload)
        if (!survivor) continue
        if (!survivor.versionOf) return survivor
        return music.find(item => item.filename === survivor.versionOf && !item.versionOf)
      }
    }
    const current = originalSong.value
    const active = current && updatedGroup(current)
    if (current && active && current.filename !== active.filename) {
      promotion = { from: current.filename, to: active.filename }
    }
    const selected = new Map<string, string>()
    for (const song of songs.value) {
      const choice = performanceFor(song.filename)
      if (!choice) continue
      const group = updatedGroup(song)
      const take = updated(choice.upload)
      if (group && take?.versionOf === group.filename) selected.set(group.filename, 'upload:' + take.filename)
    }
    choices.value = selected
    versions.value = music.filter(song => song.versionOf)
    songs.value = music.filter(song => !song.versionOf)
    if (current) {
      currentIndex.value = songs.value.findIndex(song => song.filename === active?.filename)
      if (currentIndex.value < 0) isPlaying.value = false
    }
    // 首次加载: 选第一首
    if (songs.value.length > 0 && currentIndex.value < 0) {
      currentIndex.value = 0
    }
  }

  async function fetchList(quiet = false, failureNotice?: string) {
    const request = ++listRequest
    loading.value = !quiet
    try {
      const res = await getMusicList()
      if (request === listRequest && res.success) {
        applyList(res.music)
      } else if (request === listRequest && failureNotice) showRefreshNotice(failureNotice)
    } catch (cause) {
      if (!failureNotice) throw cause
      if (request === listRequest) showRefreshNotice(failureNotice)
    } finally {
      if (request === listRequest) loading.value = false
    }
  }

  // A worker can publish while the player is open. Reconcile by recording,
  // including alternate singers, only when opening or refreshing the admin list.
  async function syncCalibrations(jobs: readonly { filename: string; status: string; version: string }[]) {
    const tracks = new Map([...songs.value, ...versions.value].map(song => [song.filename, song]))
    const changed = jobs.some(job => {
      const track = tracks.get(job.filename)
      if (job.status !== 'active') return !!track?.lyricsVersion
      return track?.lyricsVersion !== job.version || track?.lipSyncVersion !== job.version
    })
    if (changed) await fetchList(true, '校准版本已变化，曲库刷新失败，请稍后重试。')
  }

  function play(index: number) {
    if (index < 0 || index >= songs.value.length) return
    slideDirection.value = index < currentIndex.value ? -1 : 1
    currentIndex.value = index
    isPlaying.value = true
  }

  function playSong(song: MusicFile) {
    const idx = songs.value.findIndex((s) => s.filename === song.filename)
    if (idx >= 0) play(idx)
  }

  function togglePlay() {
    if (currentIndex.value < 0 && songs.value.length > 0) {
      play(0)
      return
    }
    isPlaying.value = !isPlaying.value
  }

  function next() {
    if (songs.value.length === 0) return
    slideDirection.value = 1
    if (shuffleMode.value === 'on') {
      if (songs.value.length === 1) {
        currentIndex.value = 0
      } else {
        let idx = Math.floor(Math.random() * songs.value.length)
        if (idx === currentIndex.value) idx = (idx + 1) % songs.value.length
        currentIndex.value = idx
      }
    } else {
      currentIndex.value = (currentIndex.value + 1) % songs.value.length
    }
    isPlaying.value = true
  }

  function prev() {
    if (songs.value.length === 0) return
    slideDirection.value = -1
    currentIndex.value =
      (currentIndex.value - 1 + songs.value.length) % songs.value.length
    isPlaying.value = true
  }

  // Both layouts operate on the same queue, including after a rotation.
  const playMode = computed(() => {
    if (repeatMode.value === 'one') return 'repeat-one'
    return shuffleMode.value === 'on' ? 'shuffle' : 'repeat-all'
  })
  const playModeLabel = computed(() => ({
    'repeat-all': '列表循环',
    shuffle: '随机播放',
    'repeat-one': '单曲循环',
  })[playMode.value])
  function cyclePlayMode() {
    const current = playMode.value
    shuffleMode.value = current === 'repeat-all' ? 'on' : 'off'
    repeatMode.value = current === 'repeat-all' ? 'off' : current === 'shuffle' ? 'one' : 'all'
  }

  function toggleShuffle() {
    shuffleMode.value = shuffleMode.value === 'off' ? 'on' : 'off'
  }

  function cycleRepeat() {
    const order: RepeatMode[] = ['off', 'all', 'one']
    const idx = order.indexOf(repeatMode.value)
    repeatMode.value = order[(idx + 1) % order.length]
  }

  function stop() {
    isPlaying.value = false
    currentIndex.value = -1
  }

  // 管理员
  async function upload(file: File, title?: string, artist?: string, lyrics?: File | null, cover?: File | null, isAiCover = false, versionOf = '') {
    const res = await uploadMusic(file, title, artist, lyrics, cover, isAiCover, versionOf)
    if (res.success) await fetchList(true, '上传成功，请刷新曲库。')
    return res
  }

  async function uploadCover(filename: string, cover: File) {
    const res = await uploadMusicCover(filename, cover)
    if (res.success) await fetchList(true, '封面上传成功，请刷新曲库。')
    return res
  }

  function wasPromoted(from: string | undefined, to: string) {
    return promotion?.from === from && promotion?.to === to
  }

  function verifyTarget(filename: string, group: string) {
    if (!songs.value.some(s => s.filename === group) ||
        (filename !== group && !performancesFor(group).some(t => t.upload.filename === filename))) {
      throw new Error('版本列表已变化，请刷新后再试。')
    }
  }

  async function replaceAudio(filename: string, group: string, file: File, lyrics?: File | null) {
    verifyTarget(filename, group)
    const res = await replaceMusicAudio(filename, group, file, lyrics)
    if (!res.success) {
      const errors: Record<string, string> = {
        'not authorized': '请重新登录管理员账号。',
        conflict: '版本列表已变化，请刷新后再试。',
        'invalid audio': '音频损坏或格式不受支持，已保留原版本。',
        'invalid lyrics': '歌词无法解析，已保留原版本。',
      }
      throw new Error(errors[res.code ?? ''] ?? '未能确认替换结果，请刷新曲库。')
    }
    if (res.replaced !== filename || !res.filename || !Array.isArray(res.music)) {
      throw new Error('未能确认替换结果，请刷新曲库。')
    }
    // Swapping the group key also re-parents every alternate. Reconcile in
    // one tick so a selected sibling never briefly plays the original.
    ++listRequest
    loading.value = false
    applyList(res.music, { from: filename, to: res.filename })
    return res
  }

  async function remove(filename: string, groupFilename?: string) {
    const group = groupFilename ?? filename
    verifyTarget(filename, group)
    if (!!groupFilename !== !!performancesFor(group).length) {
      throw new Error('版本列表已变化，请刷新后再试。')
    }
    const res = await deleteMusic(filename, groupFilename)
    if (!res.success) {
      if (res.code === 'not authorized') throw new Error('请重新登录管理员账号。')
      throw new Error(res.code === 'conflict' ? '版本列表已变化，请刷新后再试。' : '删除失败，请刷新后再试。')
    }

    // Apply the server's decision in one tick. A failed follow-up GET must not
    // turn a successful deletion into a retry or reset a surviving stream.
    const idx = songs.value.findIndex(s => s.filename === group)
    const chosen = choices.value.get(group)
    const promoted = versions.value.find(v => v.filename === res.promoted && v.versionOf === group)
    if (filename === group && res.promoted) promotion = { from: group, to: res.promoted }
    if (idx < 0 || (groupFilename && filename === group && !promoted)) {
      await fetchList(true, '删除成功，请刷新曲库。')
      return res
    }
    if (filename !== group) {
      versions.value = versions.value.filter(v => v.filename !== filename)
      if (chosen === 'upload:' + filename) choices.value.delete(group)
    } else if (promoted) {
      songs.value[idx] = { ...promoted, versionOf: undefined }
      versions.value = versions.value.filter(v => v.filename !== promoted.filename)
        .map(v => v.versionOf === group ? { ...v, versionOf: promoted.filename } : v)
      choices.value.delete(group)
      if (chosen && chosen !== 'upload:' + promoted.filename) choices.value.set(promoted.filename, chosen)
    } else {
      choices.value.delete(group)
      songs.value.splice(idx, 1)
      if (!songs.value.length) stop()
      else if (idx < currentIndex.value) currentIndex.value--
      else if (idx === currentIndex.value) currentIndex.value = Math.min(idx, songs.value.length - 1)
    }
    // Another admin may have changed other versions since this list was opened.
    void fetchList(true).catch(() => console.warn('删除成功，曲库同步失败，请刷新。'))
    return res
  }

  async function reorder(order: string[]) {
    const res = await reorderMusic(order)
    if (res.success) await fetchList() // fetchList 按 filename 保持当前播放曲
    return res
  }

  function getStreamUrl(filename: string) {
    return getMusicStreamUrl(filename)
  }

  return {
    songs,
    versions,
    hasNichikaVersion,
    replaceAudio,
    currentIndex,
    slideDirection,
    currentSong,
    originalSong,
    playbackNotice,
    firstAlternateTitle,
    currentPerformance,
    duet,
    duetPending,
    harmonyGuest,
    harmonySinging,
    stageEnabled,
    duetFallback,
    nichikaSource,
    currentStreamUrl,
    currentCover,
    currentAiCover,
    durationText,
    phoneActive,
    cancelResume,
    performancesFor,
    performanceFor,
    selectPerformance,
    singerSelection,
    isPlaying,
    currentTime,
    duration,
    loading,
    shuffleMode,
    repeatMode,
    playMode,
    playModeLabel,
    cyclePlayMode,
    isEmpty,
    fetchList,
    syncCalibrations,
    play,
    playSong,
    togglePlay,
    next,
    prev,
    toggleShuffle,
    cycleRepeat,
    stop,
    upload,
    uploadCover,
    remove,
    wasPromoted,
    reorder,
    getStreamUrl,
    coverFor,
  }
})
