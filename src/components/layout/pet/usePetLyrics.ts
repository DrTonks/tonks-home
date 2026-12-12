/**
 * 桌宠歌词与间奏共用一次 LRC 加载和同一条播放时钟。
 * 气泡显示仍由 currentLyric 决定。间奏只提供可用时间窗，不退出唱歌状态。
 */
import { readonly, ref, watch, onScopeDispose } from 'vue'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { getLyrics } from '@/api/music'
import { parseLRC, currentLyric, type LyricLine } from '@/lib/lrc'
import type { PetState } from './state'
import type { SpeechBubbleApi } from './useSpeechBubble'

const MIN_BLANK = 6
const START_MARGIN = 4.5
const RETURN_MARGIN = 1.5

export function usePetLyrics(state: PetState, bubble: SpeechBubbleApi) {
  const store = useMusicStore()
  const { audioEl } = useAudioAnalyzer()
  const interlude = ref<string | null>(null)
  let lyrics: LyricLine[] = []
  let generation = 0
  let loading = false
  let lastKey = ''
  let introTimer: ReturnType<typeof setTimeout> | null = null

  function clearIntro() {
    if (introTimer) clearTimeout(introTimer)
    introTimer = null
  }

  function hideLyrics() {
    clearIntro()
    if (lastKey && bubble.isMusicMode()) bubble.hide()
    lastKey = ''
  }

  // 只在开始唱歌时显示音符，切换演唱立绘不会重置计时器。
  function showIntro() {
    bubble.showNotes()
    lastKey = 'N'
    clearIntro()
    introTimer = setTimeout(() => {
      if (lastKey === 'N') hideLyrics()
    }, 3000)
  }

  function clearInterlude() {
    interlude.value = null
  }

  // 仅在当前没有歌词时调用。以“下一句前六秒是否已收起歌词”复用
  // currentLyric 的七秒展示规则，避免这里另写一份歌词时长。
  function blankKey(t: number, margin: number) {
    const media = audioEl.value
    const filename = store.currentSong?.filename
    if (!media || !filename || !state.singingState.value || state.rageActive.value ||
        !store.isPlaying || media.paused || media.ended || media.seeking ||
        media.readyState < 3 || !Number.isFinite(t) || t < 20) return null
    const i = lyrics.findIndex(line => line.time > t)
    if (i < 2) return null // 前奏、第一句后、尾奏和纯音乐
    const next = lyrics[i].time
    if (next - t < margin || next >= media.duration) return null
    // LRC 精度为毫秒。容忍浮点减法在整六秒边界处的舍入误差。
    if (currentLyric(lyrics, next - MIN_BLANK + 1e-6)) return null
    return filename + ':' + next
  }

  function canStartInterlude() {
    const t = audioEl.value?.currentTime
    return interlude.value !== null && t !== undefined && !currentLyric(lyrics, t) &&
      blankKey(t, START_MARGIN) === interlude.value
  }

  function update() {
    if (!state.singingState.value || state.rageActive.value || !store.isPlaying) {
      clearInterlude()
      return
    }
    const t = audioEl.value?.currentTime ?? store.currentTime
    const line = currentLyric(lyrics, t)
    if (line) {
      clearInterlude()
      const key = 'L' + line.time
      if (key !== lastKey) {
        clearIntro()
        bubble.showLyric(line.texts[0] ?? '', line.texts[1] ?? '')
        lastKey = key
      }
      return
    }
    const gap = blankKey(t, RETURN_MARGIN)
    if (lastKey && (lastKey !== 'N' || gap)) hideLyrics()
    // 临近下一句只允许已经开始的动作收尾，拖到空档末尾不新起步。
    interlude.value = gap && gap !== interlude.value ? blankKey(t, START_MARGIN) : gap
  }

  watch(
    [() => !!state.singingState.value, () => store.currentSong?.filename, () => !!store.currentSong?.hasLyrics],
    ([singing, filename, hasLyrics], [wasSinging, oldFilename, hadLyrics]) => {
      if (filename !== oldFilename || hasLyrics !== hadLyrics) {
        ++generation
        loading = false
        lyrics = []
        clearInterlude()
        hideLyrics()
      }
      if (!singing) {
        clearInterlude()
        hideLyrics()
        return
      }
      if (!wasSinging) showIntro()
      update()
      // 暂停、继续、间奏和切换立绘都复用同一曲目的请求与解析结果。
      if (!filename || !hasLyrics || loading || lyrics.length) return
      loading = true
      const token = generation
      void getLyrics(filename).then(raw => {
        if (generation !== token || store.currentSong?.filename !== filename) return
        loading = false
        lyrics = parseLRC(raw)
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
    clearIntro()
    clearInterlude()
  })
  return { interlude: readonly(interlude), canStartInterlude }
}
