import { computed, onScopeDispose, ref, watch } from 'vue'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'

const GREETING_MS = 4200
const INVITE_MS = 7500
const WAIT_MS = 12000

/** Owns the visit, not the user's persistent pet or choice of audio. */
export function useSongGuest() {
  const music = useMusicStore()
  const env = usePetEnvStore()
  const { audioEl } = useAudioAnalyzer()
  const greeting = ref('')
  const guest = computed(() => env.activePetType !== 'nichika' && env.nichikaOnStage)
  let introduced: string | undefined
  let helloTimer: ReturnType<typeof setTimeout>
  let leaveTimer: ReturnType<typeof setTimeout>

  // A resident sings along even with the original. A guest sings only her
  // own recording. Give the lyric line priority, including mid-invitation
  // switches, resume after a pause, and a guest becoming the resident.
  const singing = computed(() => music.isPlaying &&
    (!!music.nichikaSource || env.activePetType === 'nichika'))
  function clearGreeting() {
    clearTimeout(helloTimer)
    greeting.value = ''
  }
  watch(singing, active => {
    if (active && music.nichikaSource !== 'original') clearGreeting()
  })

  // A seek past the opening should not cover a sung phrase with the greeting.
  watch(() => !!greeting.value && music.nichikaSource === 'original' && music.currentTime > GREETING_MS / 1000,
    pastOpening => { if (pastOpening) clearGreeting() })

  function leave() {
    clearGreeting()
    clearTimeout(leaveTimer)
    env.nichikaOnStage = false
  }

  const hasAlternate = computed(() => !!music.originalSong && music.hasNichikaVersion(music.originalSong.filename))
  watch([() => music.originalSong?.recordingId ?? music.originalSong?.filename, () => music.nichikaSource,
    () => music.isPlaying, () => music.singerSelection, () => music.duet, () => music.duetPending, hasAlternate],
  ([name, singer, playing, revision], [previous, previousSinger, wasPlaying, lastRevision, previousDuet]) => {
    const switched = name !== previous
    const picked = lastRevision !== undefined && revision !== lastRevision
    if (switched) {
      leave()
      introduced = undefined
    }
    // A duet already has two performers. Don't cover the opening lyrics
    // with a solo invitation, or keep the temporary cast after pausing.
    if (music.duetPending || music.duet) {
      leave()
      env.nichikaOnStage = !!music.duet && playing
      return
    }
    if (!name || (!singer && !hasAlternate.value)) return leave()

    if (!singer) {
      // Deleting the playing duet also restores the original, without a manual pick.
      if (!playing || (!switched && (picked || previousSinger || previousDuet))) return leave()
      // Offer the alternate once per track, never on every pause/resume.
      if (introduced === name || (!switched && wasPlaying)) return
    } else if (!playing && !picked && (!wasPlaying || audioEl.value?.ended)) {
      return leave()
    }

    if (!playing && singer === 'original') clearGreeting()
    clearTimeout(leaveTimer)
    if (!env.nichikaOnStage) {
      env.nichikaOnStage = true
      // Introduce an uploaded original once. Only the caption is replaced,
      // so playback and lip sync continue underneath the short greeting.
      const firstOriginal = singer === 'original' && playing && introduced !== name
      introduced = name
      if (!singing.value || firstOriginal) {
        greeting.value = '......这首歌我也会唱哦！'
        helloTimer = setTimeout(clearGreeting, GREETING_MS)
      }
    }
    if (!singer || !playing) {
      leaveTimer = setTimeout(leave, singer ? WAIT_MS : INVITE_MS)
    }
  }, { immediate: true })

  onScopeDispose(leave)
  return { guest, greeting }
}
