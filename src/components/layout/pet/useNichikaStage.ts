import { ref, watch, type Ref } from 'vue'
import type { LyricLine } from '@/lib/lrc'
import { pick, type Pose } from './nichikaLife'

const bright: Pose[] = ['smile3', 'smile1', 'smile2']
const soft: Pose[] = ['smile2', 'shy1', 'smile3']
const unscored = [...new Set([...bright, ...soft])]
const resting: Pose[] = ['wait1', 'wait2', 'wait3', 'wait4']

// Only change the arms on a phrase boundary. Keep the audio-driven jaw and
// the independent eye/head track running through the costume's arm relay.
export function useNichikaStage(
  track: () => string | undefined,
  line: Ref<LyricLine | null>,
  emphasis: (start: number) => boolean | undefined,
  glance: () => void,
) {
  const pose = ref<Pose>('smile3')
  let nextChange = 0
  let nextGlance = Infinity
  const recent: Pose[] = []

  watch([track, line], ([song, lyric], [oldSong], cleanup) => {
    if (!song || song !== oldSong) {
      recent.length = 0
      nextChange = 0
      pose.value = 'smile3'
    }
    if (!song) return
    if (!lyric) {
      // Short breaths keep the pose. Long solos and instrumentals get a
      // quieter rotation, cancelled as soon as this singer has another line.
      function rest() {
        pose.value = resting.includes(pose.value) ? pick(resting.filter(p => p !== pose.value)) : 'wait2'
        nextChange = 0
        timer = setTimeout(rest, 10000 + Math.random() * 5000)
      }
      let timer = setTimeout(rest, 2600)
      cleanup(() => clearTimeout(timer))
      return
    }
    const now = performance.now()
    if (now < nextChange) {
      if (now >= nextGlance) {
        glance()
        nextGlance = Infinity
      }
      return
    }
    const strong = emphasis(lyric.time)
    const pool = strong === undefined ? unscored : strong ? bright : soft
    // A-B-A is fine, but break a mechanical A-B-A-B loop on sustained phrases.
    const avoid = recent[0] === recent[2] ? recent[1] : undefined
    pose.value = pick(pool.filter(p => p !== recent[0] && p !== avoid))
    recent.unshift(pose.value)
    recent.length = Math.min(recent.length, 3)
    nextChange = now + 8000 + Math.random() * 4000
    nextGlance = now + 4000 + Math.random() * 1800
  }, { immediate: true })
  return pose
}

// MusicControls reuses one audio element and normally advances without
// pausing. Only the transition made by its own ended handler gets a comment.
export function useNichikaFinish(
  player: Ref<HTMLAudioElement | null>,
  source: () => string,
  singing: Ref<boolean>,
  line: Ref<LyricLine | null>,
  eligible: () => boolean,
  comment: (stopped: boolean) => string | undefined,
) {
  const caption = ref('')
  let heard = false
  let ended = false
  watch(player, (audio, _, cleanup) => {
    if (!audio) return
    let expire: ReturnType<typeof setTimeout>
    function markEnd() {
      if (!heard || !singing.value || !eligible()) return
      ended = true
      // Repeat-one can restart without a source change. Never carry that
      // event over to the next manual skip.
      expire = setTimeout(() => { ended = false }, 0)
    }
    audio.addEventListener('ended', markEnd, true)
    cleanup(() => {
      audio.removeEventListener('ended', markEnd, true)
      clearTimeout(expire)
      ended = false
    })
  }, { immediate: true })

  watch([source, singing, line, player], ([url, on, lyric, audio], [previous, , , oldAudio], cleanup) => {
    const natural = ended
    ended = false
    if (previous !== url || audio !== oldAudio) heard = false
    if (on && lyric) heard = true
    if (!natural || !audio || audio !== oldAudio || lyric || (on ? previous === url : !audio.ended)) return

    let timer = setTimeout(() => {
      if (!eligible() || (!on && !audio.ended)) return
      caption.value = comment(!on) ?? ''
      if (caption.value) timer = setTimeout(() => { caption.value = '' }, 3800)
    }, 1100)
    cleanup(() => {
      clearTimeout(timer)
      caption.value = ''
    })
  }, { immediate: true })
  return caption
}

// Count natural restarts of this recording only. Never talk over the music,
// infer loops from seeks, or keep a listening history beyond the current song.
export function useRepeatAside(
  player: Ref<HTMLAudioElement | null>, source: () => string, playing: () => boolean,
  eligible: () => boolean, comment: () => void,
) {
  let finishes = 0
  let shown = false
  watch([player, source], ([audio, url], _, cleanup) => {
    finishes = 0
    shown = false
    if (!audio || !url) return
    const end = () => { finishes++ }
    audio.addEventListener('ended', end, true)
    cleanup(() => audio.removeEventListener('ended', end, true))
  }, { immediate: true })

  watch([playing, player, source], ([on, audio, url], [wasPlaying, previous, track], cleanup) => {
    if (!wasPlaying || on || audio !== previous || url !== track || !audio ||
      audio.ended || finishes < 2 || shown || !eligible()) return
    const timer = setTimeout(() => {
      if (audio.ended || !audio.paused || audio.currentTime < 5 || !eligible()) return
      shown = true
      comment()
    }, 1400)
    cleanup(() => clearTimeout(timer))
  })
}
