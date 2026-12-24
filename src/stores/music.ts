import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import {
  getMusicList,
  uploadMusic,
  deleteMusic,
  reorderMusic,
  getMusicStreamUrl,
  getMusicCoverUrl,
  uploadMusicCover,
  type MusicFile,
} from '@/api/music'
import { performancesFor as bundled, type Performance } from '@/lib/performances'

export type ShuffleMode = 'off' | 'on'
export type RepeatMode = 'off' | 'all' | 'one'

export const useMusicStore = defineStore('music', () => {
  const songs = ref<MusicFile[]>([])
  const currentIndex = ref(-1)
  const slideDirection = ref<1 | -1>(1)
  const isPlaying = ref(false)
  const currentTime = ref(0) // 播放进度（秒），由 MusicControls 同步 —— 供 LRC 歌词等复用
  const duration = ref(0)
  const loading = ref(false)
  const shuffleMode = ref<ShuffleMode>('off')
  const repeatMode = ref<RepeatMode>('all')

  // Keep the queue keyed by the uploaded original. Changing singers never
  // duplicates a track. Uploads use their own stream, lyrics and mouth track.
  const versions = ref<MusicFile[]>([])
  const groups = computed(() => {
    const map = new Map<string, Performance[]>()
    for (const upload of versions.value) {
      const key = upload.versionOf
      if (!key) continue
      const group = map.get(key) ?? [...bundled(key)]
      group.push({
        id: 'upload:' + upload.filename, artist: upload.artist, upload,
        audioUrl: getMusicStreamUrl(upload.filename),
        isAiCover: upload.isAiCover === true,
        coverUrl: upload.hasCover ? getMusicCoverUrl(upload.filename) + '?v=' + (upload.coverVersion ?? 0) : undefined,
      })
      map.set(key, group)
    }
    return map
  })
  function performancesFor(filename: string): readonly Performance[] {
    return groups.value.get(filename) ?? bundled(filename)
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

  const firstAlternateTitle = computed(() =>
    songs.value.find(song => performancesFor(song.filename).some(t => t.artist.trim() === '七草日花') && performanceFor(song.filename)?.artist.trim() !== '七草日花')?.title,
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
  const currentSong = computed<MusicFile | null>(() => {
    const song = originalSong.value
    const take = currentPerformance.value
    if (!song || !take) return song
    if (take.upload) return take.upload
    return {
      ...song,
      artist: take.artist,
      hasCover: true,
      coverUrl: take.coverUrl,
      hasLipSync: true,
      lipSyncVersion: take.mouthUrl,
    }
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

  async function fetchList() {
    loading.value = true
    try {
      const res = await getMusicList()
      if (res.success) {
        const prevFilename = originalSong.value?.filename
        versions.value = res.music.filter(song => song.versionOf)
        songs.value = res.music.filter(song => !song.versionOf)
        for (const name of choices.value.keys()) {
          if (!songs.value.some(song => song.filename === name) || !performanceFor(name)) choices.value.delete(name)
        }
        if (prevFilename && !songs.value.some((s) => s.filename === prevFilename)) {
          currentIndex.value = -1
          isPlaying.value = false
        } else if (prevFilename) {
          currentIndex.value = songs.value.findIndex((s) => s.filename === prevFilename)
        }
        // 首次加载: 选第一首
        if (songs.value.length > 0 && currentIndex.value < 0) {
          currentIndex.value = 0
        }
      }
    } finally {
      loading.value = false
    }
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
    if (res.success) await fetchList()
    return res
  }

  async function uploadCover(filename: string, cover: File) {
    const res = await uploadMusicCover(filename, cover)
    if (res.success) await fetchList()
    return res
  }

  async function remove(filename: string) {
    const res = await deleteMusic(filename)
    if (!res.success) throw new Error('Music deletion failed')
    {
      const wasCurrent = originalSong.value?.filename === filename
      const wasPlaying = isPlaying.value
      await fetchList()
      if (wasCurrent) {
        if (songs.value.length === 0) {
          stop()
        } else {
          // 切到下一首（已 fetchList，currentIndex 已更新）
          const newIdx = Math.min(currentIndex.value, songs.value.length - 1)
          currentIndex.value = newIdx
          isPlaying.value = wasPlaying
        }
      }
    }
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

  function getCoverUrl(filename: string) {
    return getMusicCoverUrl(filename)
  }

  return {
    songs,
    currentIndex,
    slideDirection,
    currentSong,
    originalSong,
    playbackNotice,
    firstAlternateTitle,
    currentPerformance,
    nichikaSource,
    currentStreamUrl,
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
    isEmpty,
    fetchList,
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
    reorder,
    getStreamUrl,
    getCoverUrl,
  }
})
