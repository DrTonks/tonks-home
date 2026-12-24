import { computed, watch, type Ref } from 'vue'
import { usePetEnvStore } from '@/stores/petEnv'

// 两位常驻桌宠共用一套让麦规则。切声线不会改变歌曲文件名，音频信号也可能一直存在。
export function useResidentSinging(
  hasSignal: Ref<boolean>,
  start: () => void,
  stop: () => void,
  ready: () => boolean,
  spawnNotes?: (count: number) => void,
) {
  const env = usePetEnvStore()
  const canSing = computed(() => env.isMusicPlaying && !env.listeningToNichika)
  watch([canSing, hasSignal], ([allowed, signal]) => {
    if (!allowed) stop()
    else if (signal) start()
  })

  // 旁听只复用音符粒子，无需口型、歌词和第二套逐帧循环。
  if (spawnNotes) watch(
    () => env.listeningToNichika && env.isMusicPlaying && !env.isCollapsing && ready(),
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
