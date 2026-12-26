import { type Ref, computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { useDocumentVisibility, useMediaQuery, useWindowFocus } from '@vueuse/core'
import { createCameoClock } from './priestessCameo'

export function usePriestessCameo(shown: Ref<boolean>, available: () => boolean, resting: () => boolean) {
  const focused = useWindowFocus()
  const visibility = useDocumentVisibility()
  const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  const allowed = computed(() => visibility.value === 'visible' && available())
  const automatic = computed(() => allowed.value && focused.value && !reduce.value && !saveData)
  const pending = ref(false)
  const mounted = ref(false)
  let manual = false
  let timer: ReturnType<typeof setTimeout>
  const clock = createCameoClock(() => { pending.value = true })
  const Cameo = defineAsyncComponent({
    loader: () => import('./PriestessCameo.vue'),
    errorComponent: () => null,
    onError(_error, _retry, fail) { dismiss(); fail() },
  })

  function dismiss() {
    clearTimeout(timer)
    pending.value = false
    if (shown.value && !reduce.value && visibility.value === 'visible') {
      // Keep the last WebGL frame alive until the exit transition finishes.
      timer = setTimeout(() => { mounted.value = false }, 460)
    } else mounted.value = false
    shown.value = false
  }
  function start(preview = false) {
    if (mounted.value || !allowed.value) return
    manual = preview
    pending.value = false
    mounted.value = true
    timer = setTimeout(dismiss, 16_000)
  }
  function ready() {
    if (!mounted.value || !allowed.value || (!manual && (!automatic.value || !resting()))) return dismiss()
    clearTimeout(timer)
    if (!manual) clock.shown()
    shown.value = true
    timer = setTimeout(dismiss, 14_000)
  }

  // Idle lines and glances can occur every few seconds. Roll on a quiet
  // desktop, then wait for a gap between those actions before loading.
  watch(() => automatic.value && !mounted.value,
    value => clock.update(value), { immediate: true })
  watch(() => pending.value && automatic.value && resting(), free => { if (free) start() })
  watch(allowed, ok => { if (!ok) dismiss() })
  watch(reduce, on => { if (on && !manual) dismiss() })
  onBeforeUnmount(() => {
    clock.dispose()
    clearTimeout(timer)
  })
  return { Cameo, mounted, ready, dismiss, preview: () => start(true) }
}
