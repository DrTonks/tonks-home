import { createRenderer, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { usePriestessCameo } from './usePriestessCameo'

vi.mock('@vueuse/core', () => ({
  useWindowFocus: () => ref(true),
  useDocumentVisibility: () => ref('visible'),
  useMediaQuery: () => ref(false),
}))

const renderer = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('resumes a deferred first frame, but does not re-enter after shrinking during a song', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: vi.fn() })
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const playing = ref(false)
  const shown = ref(false)
  let visit!: ReturnType<typeof usePriestessCameo>
  function mount() {
    const app = renderer.createApp({ setup() {
      visit = usePriestessCameo(shown, () => shown.value || !playing.value, () => true)
      return () => null
    } })
    app.mount({})
    return app
  }
  const initial = mount()
  await vi.advanceTimersByTimeAsync(3000)
  expect(visit.mounted.value).toBe(true)
  initial.unmount()
  const next = mount()
  await nextTick()
  expect(visit.mounted.value).toBe(true)
  visit.ready()
  await nextTick()
  expect(shown.value).toBe(true)
  expect(localStorage.setItem).toHaveBeenCalledWith('tonks:priestess:meetings', '1')
  playing.value = true
  visit.dismiss()
  await vi.advanceTimersByTimeAsync(600)
  playing.value = false
  await vi.advanceTimersByTimeAsync(300000)
  expect(visit.mounted.value).toBe(false)
  expect(localStorage.setItem).toHaveBeenCalledOnce()
  next.unmount()
})
