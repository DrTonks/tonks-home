import { computed, watch, type Ref } from 'vue'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'

// 两位常驻桌宠共用一套让麦规则。切声线不会改变歌曲文件名，音频信号也可能一直存在。
export function useResidentSinging(
  hasSignal: Ref<boolean>,
  start: () => void,
  stop: () => void,
  ready: () => boolean,
  spawnNotes?: (count: number) => void,
  performer: 'priestess' | 'live2d' = 'priestess',
) {
  const env = usePetEnvStore()
  const music = useMusicStore()
  // 切歌后只有常驻角色能接管普通歌曲，客串桌宠退出时不抢唱。
  const resident = computed(() => env.activePetType === (performer === 'live2d' ? 'live2d' : 'static'))
  const canSing = computed(() => env.isMusicPlaying && !env.listeningToNichika &&
    !music.duetPending && (music.duet ? performer === 'priestess' || music.harmonySinging : resident.value))
  watch([canSing, hasSignal], ([allowed, signal]) => {
    if (!allowed) stop()
    else if (signal || music.duet) start()
  })

  // 旁听只复用音符粒子，无需口型、歌词和第二套逐帧循环。
  const listening = computed(() => (resident.value && env.listeningToNichika) ||
    (performer === 'live2d' && !!music.duet && (resident.value || music.harmonyGuest) && !music.harmonySinging))
  if (spawnNotes) watch(
    () => listening.value && env.isMusicPlaying && !env.isCollapsing && ready(),
    (listening, _, cleanup) => {
      if (!listening) return
      let timer: ReturnType<typeof setTimeout>
      function emit() {
        if (document.hidden) return
        if (hasSignal.value) spawnNotes?.(2)
        timer = setTimeout(emit, 1600 + Math.random() * 900)
      }
      function refresh() {
        clearTimeout(timer)
        emit()
      }
      emit()
      document.addEventListener('visibilitychange', refresh)
      cleanup(() => {
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', refresh)
      })
    },
    { immediate: true },
  )

  return canSing
}
