import { computed, ref, shallowRef, watch } from 'vue'
import { getLyrics } from '@/api/music'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { requestMouthTrack, sampleMouth } from '@/lib/lip-sync'
import { parseLRC, currentLyric, LYRIC_HOLD_SECONDS, type LyricLine } from '@/lib/lrc'
import type { SpeechBubbleApi } from './useSpeechBubble'
import { singingLines, withVocalises, type SingingLine } from './singingCues'
import { createPhraseSampler, type SingingShape } from './singingViseme'
import { inNoteCue, musicNoteCues } from './musicNoteCues'

export function useSpineSinging(bubble: SpeechBubbleApi, suspended: () => boolean) {
  const music = useMusicStore()
  const { audioEl, hasSignal } = useAudioAnalyzer()
  const lyrics = shallowRef<LyricLine[]>([])
  let frames: Uint8Array | undefined
  const singing = computed(() => !!music.currentSong && music.isPlaying && !music.duetPending && !suspended())
  // Keep the last song in memory across pauses; discard its requests on change.
  // A shallowRef would force the LRC watcher to reload on every take change.
  const track = ref<string>()
  watch([singing, () => music.currentSong], ([active, song]) => {
    if (active || song?.filename !== track.value) track.value = active ? song?.filename : undefined
  }, { immediate: true })
  watch([track, () => music.currentSong?.hasLyrics, () => music.currentSong?.lipSyncVersion, () => music.duet],
    ([name], _, cleanup) => {
      const song = music.currentSong
      if (!name || !song?.hasLyrics || name !== song.filename || music.duetPending) return
      if (music.duet) {
        frames = music.duet.nichika.mouth
        cleanup(() => { frames = undefined })
        return
      }
      const cancel = requestMouthTrack(song, data => { frames = data })
      cleanup(() => {
        cancel()
        frames = undefined
      })
    }, { immediate: true })

  // Each recording has its own timeline, including takes in the same group.
  watch([track, () => music.currentSong?.hasLyrics, () => music.duet, () => music.currentSong?.lyricsVersion],
    ([name, hasLyrics, , version], _, cleanup) => {
      if (!name || !hasLyrics || name !== music.currentSong?.filename || music.duetPending) return
      const prepared = music.duet?.nichika.lines ?? music.duetFallback
      if (prepared) {
        lyrics.value = prepared
        cleanup(() => { lyrics.value = [] })
        return
      }
      let cancelled = false
      void getLyrics(name, undefined, version).then(text => {
        if (cancelled) return
        lyrics.value = parseLRC(text)
      })
      cleanup(() => {
        cancelled = true
        lyrics.value = []
      })
    }, { immediate: true })

  const phrases = computed(() => singingLines(lyrics.value, music.currentSong?.lipSyncVersion))
  const line = computed<SingingLine | null>(() => singing.value ? currentLyric(phrases.value, music.currentTime) : null)
  // A wordless solo animates the mouth, without a lyric bubble or a fake interlude.
  const vocals = computed(() => music.duet ? phrases.value
    : withVocalises(phrases.value, music.currentSong?.lipSyncVersion))
  const cues = computed(() => musicNoteCues(vocals.value, !!music.currentSong?.hasLyrics, music.duet, 'nichika'))
  const notes = computed(() => singing.value && !line.value && inNoteCue(cues.value, music.currentTime))
  watch([line, notes], ([lyric, showNotes]) => {
    if (lyric) bubble.showLyric(lyric.texts[0] ?? '', lyric.texts[1] ?? '')
    else if (showNotes) bubble.showNotes()
    else if (bubble.isMusicMode()) bubble.hide()
  }, { immediate: true })

  // timeupdate can lag the media clock by a syllable. Keep the UI on its
  // normal cadence, but look up both jaw and vowel on the actual audio time.
  // Advance a shared cursor between frames and rewind it on backwards seeks.
  const phraseAt = computed(() => {
    const rows = vocals.value.map((row, i, all) => ({
      ...row, end: Math.min(row.end ?? row.time + LYRIC_HOLD_SECONDS, all[i + 1]?.time ?? Infinity),
    }))
    let index = 0
    return (time: number) => {
      while (index > 0 && time < rows[index]!.time) index--
      while (index + 1 < rows.length && time >= rows[index + 1]!.time) index++
      const row = rows[index]
      return row && time >= row.time && time < row.end ? row : undefined
    }
  })
  function playbackTime() {
    const audio = audioEl.value
    if (!singing.value || !phrases.value.length || !audio || audio.paused || audio.seeking ||
        audio.ended || audio.readyState < 3 || document.hidden) return
    return audio.currentTime
  }
  let lastLine: LyricLine | undefined
  let lastFrames: Uint8Array | undefined
  let sampleShape: ReturnType<typeof createPhraseSampler>
  function vowel(): SingingShape {
    const time = playbackTime()
    if (!frames || time === undefined) return 'neutral'
    const current = phraseAt.value(time)
    if (!current) return 'neutral'
    if (current.sustain) {
      const [, from, until, shape] = current.sustain
      return time >= from && time < until ? shape : 'neutral'
    }
    if (current !== lastLine || frames !== lastFrames) {
      lastLine = current
      lastFrames = frames
      sampleShape = createPhraseSampler(frames, current.time, current.end, current.texts[0] ?? '')
    }
    return sampleShape(time)
  }

  // Called by Spine's render loop. No second frame loop or Web Audio context.
  function mouth() {
    const time = playbackTime()
    if (time === undefined || !phraseAt.value(time)) return 0
    if (frames) {
      const value = sampleMouth(frames, time)
      // Reinforce a local dip between syllables. A quiet sustained note must
      // retain its opening, so require louder samples on both sides.
      if (value > .07 && value < .46) {
        const shoulders = Math.min(sampleMouth(frames, time - .1), sampleMouth(frames, time + .1))
        return Math.max(0, value - Math.max(0, shoulders - value - .09) * .83)
      }
      return value
    }
    // Newly uploaded songs may still be processing. Match the Live2D fallback.
    return hasSignal.value ? .3 + .23 * Math.sin(time * 21) : 0
  }
  // Only sampled at phrase boundaries. Reuse the precomputed vocal envelope.
  function emphasis(start: number) {
    if (!frames) return
    let sum = 0
    for (let n = 0; n < 16; n++) sum += sampleMouth(frames, start + n / 8)
    return sum / 16 >= .36
  }
  // Do not put a comment over an unknown intro or the first sung line.
  const introRoom = computed(() => {
    const first = phrases.value[0]
    return !!first && first.time - music.currentTime >= 4
  })
  return { singing, mouth, vowel, line, emphasis, audioEl, introRoom }
}
