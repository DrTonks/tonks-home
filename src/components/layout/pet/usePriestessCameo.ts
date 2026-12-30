import { type Ref, computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { useDocumentVisibility, useMediaQuery, useWindowFocus } from '@vueuse/core'
import { createCameoClock } from './priestessCameo'

const MEETINGS = 'tonks:priestess:meetings'
function readVisits() {
  try {
    const count = Number(localStorage.getItem(MEETINGS))
    if (Number.isSafeInteger(count) && count > 0) return count
  } catch { /* keep the page-local count */ }
  return 0
}
const visits = ref(readVisits())
const unlocked = computed(() => visits.value > 0)

export function usePriestessCameo(shown: Ref<boolean>, available: () => boolean, resting: () => boolean) {
  const focused = useWindowFocus()
  const visibility = useDocumentVisibility()
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  const allowed = computed(() => (shown.value || visibility.value === 'visible') && available())
  const automatic = computed(() => allowed.value && focused.value && !reduce.value && !saveData)
  const pending = ref(false)
  const mounted = ref(false)
  let loading = false
  let manual = false
  let previewing = false
  const encounter = ref(1)
  let timer: ReturnType<typeof setTimeout>
  const clock = createCameoClock(() => { pending.value = true }, true)
  const Cameo = defineAsyncComponent({
    loader: () => import('./PriestessCameo.vue'),
    errorComponent: () => null,
    onError(_error, _retry, fail) { dismiss(); fail() },
  })

  function interrupt() {
    const resume = loading && !manual
    dismiss(true)
    if (resume) pending.value = true
  }
  function dismiss(interrupted = false) {
    clearTimeout(timer)
    if (!interrupted && !manual && loading) clock.failed()
    loading = false
    if (shown.value && !reduce.value && visibility.value === 'visible') {
      // Keep the last WebGL frame alive until the exit transition finishes.
      timer = setTimeout(() => { mounted.value = false }, 460)
    } else mounted.value = false
    shown.value = false
  }
  function start(source: 'auto' | 'summon' | 'preview' = 'auto') {
    if (mounted.value || !allowed.value) return
    manual = source !== 'auto'
    previewing = source === 'preview'
    encounter.value = Math.max(readVisits(), visits.value) + 1
    if (!manual) pending.value = false
    loading = true
    mounted.value = true
    timer = setTimeout(dismiss, 16_000)
  }
  function ready() {
    if (!loading) return
    if (!mounted.value || !allowed.value || (!manual && (!automatic.value || !resting()))) return interrupt()
    clearTimeout(timer)
    loading = false
    if (!previewing) {
      pending.value = false
      clock.shown(true)
      visits.value = encounter.value
      try { localStorage.setItem(MEETINGS, String(visits.value)) } catch { /* in-memory only */ }
    }
    shown.value = true
  }

  // Idle lines and glances can occur every few seconds. Roll on a quiet
  // desktop, then wait for a gap between those actions before loading.
  watch(() => automatic.value && !mounted.value,
    value => clock.update(value), { immediate: true })
  watch(() => pending.value && !mounted.value && automatic.value && resting(), free => { if (free) start() }, { immediate: true })
  watch(allowed, ok => { if (!ok && (loading || shown.value)) interrupt() })
  watch(reduce, on => { if (on && !manual) interrupt() })
  onBeforeUnmount(() => {
    clock.dispose()
    clearTimeout(timer)
  })
  return { Cameo, mounted, ready, dismiss: () => dismiss(), unlocked, encounter,
    preview: () => start('preview'), summon: () => { if (unlocked.value) start('summon') } }
}
