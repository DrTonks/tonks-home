import { createRenderer, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkOccasion, markOffered } from './phone/occasions'
import { usePriestessPhone } from './usePriestessPhone'

const admin = reactive({ isLoggedIn: true, secret: 'local-test' })
const music = reactive({ isPlaying: false, songs: [{ filename: 'song.mp3' }] })
const env = reactive({ petModal: undefined as string | undefined, activePetType: 'static', isCollapsing: false, dialogActive: false, isQuestionActive: false, nichikaInteracting: false, nichikaOnStage: false })
vi.mock('@/stores/admin', () => ({ useAdminStore: () => admin }))
vi.mock('@/stores/music', () => ({ useMusicStore: () => music }))
vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => env }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
let unmount: () => void
let record: string | null
const busy = ref(false)
const focusedEditor = vi.fn()
async function mount() {
  let model!: ReturnType<typeof usePriestessPhone>
  const app = host.createApp({ setup() {
    model = usePriestessPhone({ busy: () => busy.value, birthday: () => true, failed: vi.fn() })
    return () => null
  } })
  app.mount({})
  unmount = () => app.unmount()
  await vi.dynamicImportSettled()
  return model
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date(2026, 8, 20, 12))
  vi.stubEnv('VITE_NICHIKA_CONNECT', 'true')
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hasFocus: () => true, querySelector: focusedEditor }))
  vi.stubGlobal('localStorage', {
    getItem: () => record, setItem: (_key: string, value: string) => { record = value },
  })
  record = null
  focusedEditor.mockReset()
  admin.isLoggedIn = true
  admin.secret = 'local-test'
  env.nichikaInteracting = env.nichikaOnStage = false
  env.activePetType = 'static'
  music.isPlaying = busy.value = false
})
afterEach(() => {
  unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it.each(['guest', 'disabled'])('does not expose or schedule calls for %s', async reason => {
  if (reason === 'guest') admin.isLoggedIn = false
  else vi.stubEnv('VITE_NICHIKA_CONNECT', 'false')
  const p = await mount()
  expect(p.allowed.value).toBe(false)
  p.open('dial')
  await vi.advanceTimersByTimeAsync(15_000)
  expect(p.phone.value).toBeUndefined()
  expect(record).toBeNull()
})

it('lets guests open chat only while enabled and releases it on collapse', async () => {
  admin.isLoggedIn = false
  admin.secret = ''
  const p = await mount()
  p.open('chat')
  expect(env.petModal).toBe('priestess')
  expect(p.phone.value?.mode).toBe('chat')
  p.mounted()
  expect(p.visible.value).toBe(true)
  env.activePetType = 'live2d'
  await nextTick()
  expect(p.phone.value).toBeUndefined()
  expect(p.visible.value).toBe(false)
  expect(env.petModal).toBeUndefined()
})

it('reserves only one phone before the async screen mounts and releases on teardown', async () => {
  const p = await mount()
  env.petModal = 'nichika'
  p.open('chat')
  expect(p.phone.value).toBeUndefined()
  env.petModal = undefined
  p.open('chat')
  expect(env.petModal).toBe('priestess')
  unmount()
  unmount = () => {}
  expect(env.petModal).toBeUndefined()
})

it('never interrupts a guest singer or her visitor with an incoming call', async () => {
  const p = await mount()
  env.nichikaOnStage = true
  await vi.advanceTimersByTimeAsync(15000)
  expect(p.phone.value).toBeUndefined()
  env.nichikaInteracting = true
  env.nichikaOnStage = false
  p.open('chat')
  await vi.advanceTimersByTimeAsync(15000)
  expect(p.phone.value).toBeUndefined()
})

it('restores the desktop on credential changes or a pet switch', async () => {
  const p = await mount()
  p.open('chat')
  expect(p.visible.value).toBe(false)
  p.mounted()
  expect(p.visible.value).toBe(true)
  admin.secret = 'changed'
  await nextTick()
  expect(p.visible.value).toBe(false)
  await vi.dynamicImportSettled()
  p.open('dial')
  p.mounted()
  env.activePetType = 'nichika'
  await nextTick()
  expect(p.phone.value).toBeUndefined()
  expect(p.visible.value).toBe(false)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(p.phone.value).toBeUndefined()
})

it('keeps the pet visible until the grant succeeds and shares the day with Nichika', async () => {
  const p = await mount()
  await vi.advanceTimersByTimeAsync(11_999)
  expect(p.phone.value).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  expect(p.phone.value).toEqual({ mode: 'incoming', occasion: 'birthday' })
  p.mounted()
  expect(p.visible.value).toBe(false)
  expect(checkOccasion({ songs: [], birthday: true })).toBe('birthday')
  p.offered()
  expect(p.visible.value).toBe(true)
  expect(checkOccasion({ songs: [], birthday: true })).toBeNull()
  p.close()
  expect(p.visible.value).toBe(false)
})

it('rechecks the other pet’s shared invitation before opening', async () => {
  const p = await mount()
  markOffered('birthday')
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value).toBeUndefined()
})

it('leaves an editor alone and cancels a pending invitation if the pet becomes busy', async () => {
  const p = await mount()
  focusedEditor.mockReturnValueOnce({})
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value).toBeUndefined()
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.mode).toBe('incoming')
  busy.value = true
  await nextTick()
  expect(p.phone.value).toBeUndefined()
  expect(checkOccasion({ songs: [], birthday: true })).toBe('birthday')
  busy.value = false
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(50_000)
  expect(p.phone.value).toBeUndefined()
})

it('gives an ongoing interaction time to finish before offering the invitation', async () => {
  const p = await mount()
  busy.value = true
  await vi.advanceTimersByTimeAsync(15_000)
  expect(p.phone.value).toBeUndefined()
  busy.value = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.mode).toBe('incoming')
})

it('waits for music to stop and only interrupts an idle pet', async () => {
  music.isPlaying = true
  const p = await mount()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(p.phone.value).toBeUndefined()
  music.isPlaying = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.mode).toBe('incoming')
})
