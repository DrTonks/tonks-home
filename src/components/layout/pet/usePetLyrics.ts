/**
 * 桌宠歌词与间奏共用一次 LRC 加载和同一条播放时钟。
 * 气泡显示仍由 currentLyric 决定。间奏只提供可用时间窗，不退出唱歌状态。
 */
import { computed, readonly, ref, shallowRef, watch, onScopeDispose } from 'vue'
import { inNoteCue, musicNoteCues } from './musicNoteCues'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { getLyrics } from '@/api/music'
import { parseLRC, currentLyric, type LyricLine } from '@/lib/lrc'
import type { PetState } from './state'
import type { SpeechBubbleApi } from './useSpeechBubble'

// 三步含收麦、转身和收脚约 2.1 秒，留出回麦和播放时钟的余量。
const START_MARGIN = 3.25
const RETURN_MARGIN = 1

export function usePetLyrics(state: PetState, bubble: SpeechBubbleApi) {
  const store = useMusicStore()
  const { audioEl } = useAudioAnalyzer()
  const interlude = ref<string | null>(null)
  const lyrics = shallowRef<LyricLine[]>([])
  const cues = computed(() => musicNoteCues(lyrics.value, !!store.currentSong?.hasLyrics, store.duet, 'priestess'))
  // 日花独唱时常驻桌宠只听歌，保留上一份已解析的歌词供切回时使用。
  const listening = computed(() => !!store.nichikaSource)
  const residentSong = computed(() => listening.value ? undefined : store.currentSong)
  let loadedFile: string | undefined
  let loadedVersion: string | undefined
  let generation = 0
  let loading = false
  let lastKey = ''

  function hideLyrics() {
    if (lastKey && bubble.isMusicMode()) bubble.hide()
    lastKey = ''
  }

  function clearInterlude() {
    interlude.value = null
  }

  // 调用前已由 currentLyric 确认上一句展示结束，只需判断下一句还剩多久。
  function blankKey(t: number, margin: number) {
    const media = audioEl.value
    const filename = store.currentSong?.filename
    if (store.duet || !media || !filename || !state.singingState.value || state.rageActive.value ||
        !store.isPlaying || media.paused || media.ended || media.seeking ||
        media.readyState < 3 || !Number.isFinite(t) || t < 20) return null
    const i = lyrics.value.findIndex(line => line.time > t)
    if (i < 2) return null // 前奏、第一句后、尾奏和纯音乐
    const next = lyrics.value[i].time
    if (next - t < margin * (media.playbackRate || 1) || next >= media.duration) return null
    return filename + ':' + next
  }

  function canStartInterlude() {
    const t = audioEl.value?.currentTime
    return interlude.value !== null && t !== undefined && !currentLyric(lyrics.value, t) &&
      blankKey(t, START_MARGIN) === interlude.value
  }

  function update() {
    if (listening.value || !state.singingState.value || state.rageActive.value || !store.isPlaying) {
      clearInterlude()
      return
    }
    const t = audioEl.value?.currentTime ?? store.currentTime
    const line = currentLyric(lyrics.value, t)
    if (line) {
      clearInterlude()
      const key = 'L' + line.time
      if (key !== lastKey) {
        bubble.showLyric(line.texts[0] ?? '', line.texts[1] ?? '')
        lastKey = key
      }
      return
    }
    if (inNoteCue(cues.value, t)) {
      if (lastKey !== 'N') bubble.showNotes()
      lastKey = 'N'
    } else if (lastKey) hideLyrics()
    const gap = blankKey(t, RETURN_MARGIN)
    // 临近下一句只允许已经开始的动作收尾，拖到空档末尾不新起步。
    interlude.value = gap && gap !== interlude.value ? blankKey(t, START_MARGIN) : gap
  }

  watch(
    [() => !!state.singingState.value, () => residentSong.value?.filename,
      () => !!residentSong.value?.hasLyrics, () => store.duet, () => residentSong.value?.lyricsVersion, listening],
    ([singing, filename, hasLyrics, duet, version, listener], [, , , oldDuet]) => {
      if (listener || !filename || filename !== loadedFile || !hasLyrics || duet !== oldDuet || version !== loadedVersion) {
        ++generation
        loading = false
        if (!listener) {
          loadedFile = filename
          loadedVersion = version
          lyrics.value = []
        }
        clearInterlude()
        hideLyrics()
      }
      if (!singing || listener) {
        clearInterlude()
        hideLyrics()
        return
      }
      if (store.duetPending) return
      if (duet) lyrics.value = duet.priestess.lines
      else if (store.duetFallback) lyrics.value = store.duetFallback
      update()
      // 暂停、继续、间奏和切换立绘都复用同一曲目的请求与解析结果。
      if (!filename || !hasLyrics || loading || lyrics.value.length || store.duetFallback) return
      loading = true
      const token = generation
      void getLyrics(filename, undefined, version).then(raw => {
        if (generation !== token || store.currentSong?.filename !== filename) return
        loading = false
        lyrics.value = parseLRC(raw)
        update()
      })
    },
    { immediate: true },
  )

  watch([() => store.currentTime, () => store.isPlaying, state.rageActive], update)
  // 拖动期间 timeupdate 也可能触发。seeking 立即退出，seeked 依据真实落点重算。
  watch(audioEl, (media, _, cleanup) => {
    clearInterlude()
    if (!media) return
    const stop = ['pause', 'seeking', 'ended', 'emptied', 'waiting']
    const resume = ['playing', 'seeked']
    for (const event of stop) media.addEventListener(event, clearInterlude)
    for (const event of resume) media.addEventListener(event, update)
    cleanup(() => {
      for (const event of stop) media.removeEventListener(event, clearInterlude)
      for (const event of resume) media.removeEventListener(event, update)
    })
  }, { immediate: true })

  onScopeDispose(() => {
    ++generation
    clearInterlude()
  })
  return { interlude: readonly(interlude), canStartInterlude }
}
