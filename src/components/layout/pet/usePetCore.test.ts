import { createRenderer, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPetState, FRAMES, SLEEP_AFTER_MS } from './state'
import { usePetCore } from './usePetCore'

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const frames = new Map<number, FrameRequestCallback>()
let unmount: (() => void) | undefined
function mount() {
  let core!: ReturnType<typeof usePetCore>
  let state!: ReturnType<typeof createPetState>
  const app = host.createApp({ setup() {
    state = createPetState()
    core = usePetCore(state, ref(null), vi.fn(), vi.fn())
    return () => null
  } })
  app.mount({})
  unmount = () => { app.unmount(); unmount = undefined }
  return { core, state }
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
  vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900 })
  vi.stubGlobal('document', { hidden: false })
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
})
afterEach(() => {
  unmount?.()
  frames.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('pauses the physics and action loops and resumes exactly once after a long phone session', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const { state, core } = mount()
  vi.advanceTimersByTime(4600)
  expect(frames.size).toBe(2)
  core.setSuspended(true)
  expect(frames.size).toBe(0)
  expect(state.action.value).toBe('idle')
  // A late song-end callback must not restart the hidden desktop.
  core.resetIdleTimers()
  core.scheduleAction()
  core.scheduleBlink()
  vi.advanceTimersByTime(SLEEP_AFTER_MS + 1000)
  expect(state.mood.value).toBe('idle')
  expect(vi.getTimerCount()).toBe(0)
  core.setSuspended(false)
  core.setSuspended(false)
  expect(state.c.lastTick).toBe(performance.now())
  expect(frames.size).toBe(1)
  expect(vi.getTimerCount()).toBe(4)
  unmount?.()
  expect(frames.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps the music-owned pose and does not restart idle timers while singing', () => {
  const { state, core } = mount()
  vi.advanceTimersByTime(2000)
  state.singingState.value = 'singing-2'
  state.showFrame.value = FRAMES['singing-2']
  const song = state.t.singingTimer = setTimeout(() => {}, 5000)
  state.action.value = 'sway'
  core.setSuspended(true)
  expect(frames.size).toBe(0)
  core.setSuspended(false)
  expect(frames.size).toBe(1)
  expect(state.showFrame.value).toBe(FRAMES['singing-2'])
  expect(state.action.value).toBe('sway')
  expect(vi.getTimerCount()).toBe(1)
  clearTimeout(song)
})

it('does not re-arm on late dismissal after switching pets during a call', () => {
  const { core } = mount()
  core.setSuspended(true)
  unmount?.()
  core.setSuspended(false)
  expect(frames.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})
