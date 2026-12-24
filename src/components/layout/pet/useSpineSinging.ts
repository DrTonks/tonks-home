import { computed, ref, shallowRef, watch } from 'vue'
import { getLyrics } from '@/api/music'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { requestMouthTrack, sampleMouth } from '@/lib/lip-sync'
import { parseLRC, currentLyric, type LyricLine } from '@/lib/lrc'
import type { SpeechBubbleApi } from './useSpeechBubble'

export function useSpineSinging(bubble: SpeechBubbleApi, suspended: () => boolean) {
  const music = useMusicStore()
  const { audioEl, hasSignal } = useAudioAnalyzer()
  const lyrics = shallowRef<LyricLine[]>([])
  let frames: Uint8Array | undefined
  const singing = computed(() => !!music.currentSong && music.isPlaying && !suspended())
  // Keep the last song in memory across pauses; discard its requests on change.
  // A shallowRef would force the LRC watcher to reload on every take change.
  const track = ref<string>()
  watch([singing, () => music.currentSong], ([active, song]) => {
    if (active || song?.filename !== track.value) track.value = active ? song?.filename : undefined
  }, { immediate: true })
  watch([track, () => music.currentSong?.hasLyrics, () => music.currentSong?.lipSyncVersion],
    ([name], _, cleanup) => {
      if (!name) return
      const song = music.currentSong
      if (!song?.hasLyrics) return
      const cancel = requestMouthTrack(song, data => { frames = data })
      cleanup(() => {
        cancel()
        frames = undefined
      })
    }, { immediate: true })

  // Both recordings share the same LRC. Keep the active line during a singer change.
  watch([track, () => music.currentSong?.hasLyrics],
    ([name, hasLyrics], _, cleanup) => {
      if (!name || !hasLyrics) return
      let cancelled = false
      void getLyrics(name).then(text => {
        if (cancelled) return
        lyrics.value = parseLRC(text)
      })
      cleanup(() => {
        cancelled = true
        lyrics.value = []
      })
    }, { immediate: true })

  const line = computed(() => singing.value ? currentLyric(lyrics.value, music.currentTime) : null)
  watch([singing, line], ([active, lyric]) => {
    if (!active) {
      if (bubble.isMusicMode()) bubble.hide()
    } else if (lyric) bubble.showLyric(lyric.texts[0] ?? '', lyric.texts[1] ?? '')
    else bubble.showNotes()
  }, { immediate: true })

  // Called by Spine's render loop. No second frame loop or Web Audio context.
  function mouth() {
    const audio = audioEl.value
    if (!line.value || !audio || audio.paused || audio.seeking ||
        audio.ended || audio.readyState < 3 || document.hidden) return 0
    if (frames) return sampleMouth(frames, audio.currentTime)
    // Newly uploaded songs may still be processing. Match the Live2D fallback.
    return hasSignal.value ? .3 + .23 * Math.sin(audio.currentTime * 21) : 0
  }
  // Only sampled at phrase boundaries. Reuse the precomputed vocal envelope.
  function emphasis(start: number) {
    if (!frames) return
    let sum = 0
    for (let n = 0; n < 16; n++) sum += sampleMouth(frames, start + n / 8)
    return sum / 16 >= .36
  }
  return { singing, mouth, line, emphasis, audioEl }
}
