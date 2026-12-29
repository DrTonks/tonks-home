import { computed, ref, shallowRef, watch } from 'vue'
import { bridgeMotion, sungMotion, type BodySample } from '../welcome/bodyMotion'
import { getLyrics } from '@/api/music'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { requestMouthTrack, sampleMouth } from '@/lib/lip-sync'
import { parseLRC, currentLyric, type LyricLine } from '@/lib/lrc'
import type { SpeechBubbleApi } from './useSpeechBubble'
import { moonTake, singingLines, withVocalises, type SingingLine } from './singingCues'
import { createAccentTracker, singingJaw, parseArticulation, readArticulation, vocalWeight, type Articulation } from './articulation'
import { singingScore, shapeAt } from './singingScore'
import type { SingingShape } from './singingViseme'
import { inNoteCue, musicNoteCues } from './musicNoteCues'

export function useSpineSinging(bubble: SpeechBubbleApi, suspended: () => boolean) {
  const music = useMusicStore()
  const { audioEl, hasSignal } = useAudioAnalyzer()
  const lyrics = shallowRef<LyricLine[]>([])
  const articulation = shallowRef<Articulation>()
  const trackFrames = shallowRef<Uint8Array>()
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
        trackFrames.value = music.duet.nichika.mouth
        cleanup(() => { trackFrames.value = undefined })
        return
      }
      const cancel = requestMouthTrack(song, data => { trackFrames.value = data })
      cleanup(() => {
        cancel()
        trackFrames.value = undefined
      })
    }, { immediate: true })

  // Each recording has its own timeline, including takes in the same group.
  watch([track, () => music.currentSong?.hasLyrics, () => music.duet, () => music.currentSong?.lyricsVersion],
    ([name, hasLyrics, , version], _, cleanup) => {
      if (!name || !hasLyrics || name !== music.currentSong?.filename || music.duetPending) return
      const prepared = music.duet?.nichika.lines ?? music.duetFallback
      if (prepared) {
        lyrics.value = prepared
        articulation.value = parseArticulation(music.duet?.nichika.performance, prepared, 'duet')
        cleanup(() => {
          articulation.value = undefined
          lyrics.value = []
        })
        return
      }
      let cancelled = false
      void getLyrics(name, undefined, version, true).then(text => {
        if (cancelled) return
        lyrics.value = parseLRC(text)
        if (version) articulation.value = readArticulation(text, lyrics.value)
      })
      cleanup(() => {
        cancelled = true
        articulation.value = undefined
        lyrics.value = []
      })
    }, { immediate: true })

  const phrases = computed(() => singingLines(lyrics.value, music.currentSong?.lipSyncVersion))
  // Merge approved wordless phrases only into the singing timeline, leaving the lyrics intact.
  const vocals = computed(() => {
    if (music.duet) return phrases.value
    const solos = articulation.value?.vocalises
    if (solos?.length) return [...phrases.value, ...solos].sort((a, b) => a.time - b.time)
    return withVocalises(phrases.value, music.currentSong?.lipSyncVersion)
  })
  const scored = computed(() => singingScore(vocals.value, trackFrames.value ?? new Uint8Array()))
  const current = computed(() => singing.value ? currentLyric(scored.value, music.currentTime) : null)
  const line = computed<SingingLine | null>(() => current.value?.texts.length ? current.value : null)
  const cues = computed(() => musicNoteCues(scored.value, !!music.currentSong?.hasLyrics, music.duet, 'nichika'))
  // A scored wordless vocal is a sung phrase. Its own boundaries control the
  // notes bubble independently of the interlude schedule and its cooldown.
  const notes = computed(() => singing.value && !line.value &&
    (!!current.value || inNoteCue(cues.value, music.currentTime)))
  watch([line, notes], ([lyric, showNotes]) => {
    if (lyric) bubble.showLyric(lyric.texts[0] ?? '', lyric.texts[1] ?? '')
    else if (showNotes) bubble.showNotes()
    else if (bubble.isMusicMode()) bubble.hide()
  }, { immediate: true })

  // timeupdate can lag the media clock by a syllable. Keep the UI on its
  // normal cadence, but look up both jaw and vowel on the actual audio time.
  // Advance a shared cursor between frames and rewind it on backwards seeks.
  const phraseAt = computed(() => {
    const rows = scored.value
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
  function vowel(): SingingShape {
    const time = playbackTime()
    if (!trackFrames.value || time === undefined) return 'neutral'
    const row = phraseAt.value(time)
    return row ? shapeAt(articulation.value?.lines.get(row.time)?.cues ?? row.cues, time) : 'neutral'
  }

  // Called by Spine's render loop. No second frame loop or Web Audio context.
  function mouth() {
    const time = playbackTime()
    if (time === undefined) return 0
    const phrase = phraseAt.value(time)
    if (!phrase || (!phrase.texts.length && !trackFrames.value)) return 0
    const weight = articulation.value ? vocalWeight(articulation.value, phrase.time, time) : 1
    if (!weight) return 0
    const frames = trackFrames.value
    if (frames) return singingJaw(frames, time, weight)
    // Newly uploaded songs may still be processing. Match the Live2D fallback.
    return hasSignal.value ? .3 + .23 * Math.sin(time * 21) : 0
  }
  // Only sampled at phrase boundaries. Reuse the precomputed vocal envelope.
  function emphasis(start: number) {
    const frames = trackFrames.value
    if (!frames) return
    if (articulation.value?.lines.get(start)?.accents.length) return true
    let sum = 0
    for (let n = 0; n < 16; n++) sum += sampleMouth(frames, start + n / 8)
    return sum / 16 >= .36
  }
  // Do not put a comment over an unknown intro or the first sung line.
  const introRoom = computed(() => {
    const first = phrases.value[0]
    return !!first && first.time - music.currentTime >= 4
  })
  // Same recording and two adjacent lyric anchors as the approved +4 bridge.
  // A lyric gap alone is never a reason to synthesize a backing-vocal cue.
  const bridge = computed(() => !music.duet && !music.duetFallback &&
    music.currentSong?.lipSyncVersion === moonTake &&
    vocals.value.some((line, i, rows) => line.time === 142.92 &&
      line.sustain?.[2] === 146.012 && line.end != null && line.end >= 145.96 && line.end <= 146.06 &&
      rows[i + 1]?.time === 154.57 && /\bmoon\b[\p{P}\s~♪♫]*$/iu.test(line.texts[0] ?? '')))
  let sampledRow: SingingLine | undefined
  let strong = false
  function sampleSong(out: BodySample) {
    const time = playbackTime()
    if (time == null || !trackFrames.value) return
    if (time >= 146.06 && time < 154.57 && bridge.value) {
      bridgeMotion(out, time)
      return
    }
    const row = phraseAt.value(time)
    if (!row?.texts.length) return
    if (row !== sampledRow) {
      sampledRow = row
      strong = emphasis(row.time) === true
    }
    sungMotion(out, time, row.time, row.end, strong)
  }

  const beat = createAccentTracker()
  function onAccent() {
    const time = playbackTime()
    return beat(articulation.value, time == null ? undefined : phraseAt.value(time)?.time, time)
  }
  return { singing, onAccent, sampleSong, mouth, vowel, line, phrase: current, emphasis, audioEl, introRoom }
}
