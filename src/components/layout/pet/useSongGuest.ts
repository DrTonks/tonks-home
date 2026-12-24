import { computed, onScopeDispose, ref, watch } from 'vue'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { performancesFor } from '@/lib/performances'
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
    (music.currentPerformance?.id === 'nichika' || env.activePetType === 'nichika'))
  function clearGreeting() {
    clearTimeout(helloTimer)
    greeting.value = ''
  }
  watch(singing, active => { if (active) clearGreeting() })

  function leave() {
    clearGreeting()
    clearTimeout(leaveTimer)
    env.nichikaOnStage = false
  }

  watch([() => music.originalSong?.filename, () => music.currentPerformance?.id,
    () => music.isPlaying, () => music.singerSelection],
  ([name, singer, playing, revision], [previous, previousSinger, wasPlaying, lastRevision]) => {
    const switched = name !== previous
    const picked = lastRevision !== undefined && revision !== lastRevision
    if (switched) {
      leave()
      introduced = undefined
    }
    if (!name || !performancesFor(name).some(take => take.id === 'nichika')) return

    if (singer !== 'nichika') {
      // A deliberate switch back (or audio error fallback) must clear the stage.
      if (!playing || (!switched && (picked || previousSinger === 'nichika'))) return leave()
      // Offer the alternate once per track, never on every pause/resume.
      if (introduced === name || (!switched && wasPlaying)) return
    } else if (!playing && !picked && (!wasPlaying || audioEl.value?.ended)) {
      return leave()
    }

    clearTimeout(leaveTimer)
    if (!env.nichikaOnStage) {
      introduced = name
      env.nichikaOnStage = true
      if (!singing.value) {
        greeting.value = '......这首歌我也会唱哦！'
        helloTimer = setTimeout(clearGreeting, GREETING_MS)
      }
    }
    if (singer !== 'nichika' || !playing) {
      leaveTimer = setTimeout(leave, singer === 'nichika' ? WAIT_MS : INVITE_MS)
    }
  }, { immediate: true })

  onScopeDispose(leave)
  return { guest, greeting }
}
