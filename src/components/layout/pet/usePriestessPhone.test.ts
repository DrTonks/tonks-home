import { createRenderer, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkOccasion, markOffered } from './phone/occasions'
import { usePriestessPhone } from './usePriestessPhone'

const admin = reactive({ isLoggedIn: true, secret: 'local-test' })
const versions = ref<string[]>([])
const remasters = ref<string[]>([])
const music = reactive({
  isPlaying: false, songs: [{ filename: 'song.mp3' }],
  performancesFor: () => [
    ...versions.value.map(filename => ({ upload: { filename } })),
    ...remasters.value.map(recordingId => ({ upload: { filename: recordingId + '-new.mp3', recordingId } })),
  ],
})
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
async function mount(birthday: boolean | (() => boolean) = true) {
  let model!: ReturnType<typeof usePriestessPhone>
  const app = host.createApp({ setup() {
    model = usePriestessPhone({ busy: () => busy.value, birthday: typeof birthday === 'function' ? birthday : () => birthday, failed: vi.fn() })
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
  versions.value = []
  remasters.value = []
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

it('resumes on editor focusout, then retries one interrupted grant without redialing indefinitely', async () => {
  const p = await mount()
  focusedEditor.mockReturnValueOnce({})
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value).toBeUndefined()
  document.dispatchEvent(new Event('focusout'))
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.mode).toBe('incoming')
  busy.value = true
  await nextTick()
  expect(p.phone.value).toBeUndefined()
  expect(checkOccasion({ songs: [], birthday: true })).toBe('birthday')
  busy.value = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.mode).toBe('incoming')
  busy.value = true
  await nextTick()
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

it('checks again after editing the birthday without leaving the tab', async () => {
  const today = ref(false)
  const p = await mount(() => today.value)
  await vi.advanceTimersByTimeAsync(15_000)
  expect(p.phone.value).toBeUndefined()
  today.value = true
  await nextTick()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.occasion).toBe('birthday')
})

it('waits a full idle interval even when music stops just before the old timeout', async () => {
  const p = await mount()
  await vi.advanceTimersByTimeAsync(10_000)
  music.isPlaying = true
  await vi.advanceTimersByTimeAsync(1_999)
  music.isPlaying = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(11_999)
  expect(p.phone.value).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  expect(p.phone.value?.occasion).toBe('birthday')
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

it('deduplicates a call already presented by another tab during a grant', async () => {
  const p = await mount()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.canPresent()).toBe(true)
  markOffered('birthday')
  expect(p.canPresent()).toBe(false)
  p.close()
  await vi.advanceTimersByTimeAsync(40_000)
  expect(p.phone.value).toBeUndefined()
})

it('leaves a denied grant alone, even after focus changes', async () => {
  const p = await mount()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.mode).toBe('incoming')
  p.close()
  await nextTick()
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(30_000)
  expect(p.phone.value).toBeUndefined()
})

it.each(['uploaded', 'remastered'])('checks a new %s version when the main playlist is unchanged', async type => {
  const p = await mount(false)
  await vi.advanceTimersByTimeAsync(15_000)
  expect(p.phone.value).toBeUndefined()
  if (type === 'uploaded') versions.value = ['alternate.mp3']
  else remasters.value = ['nichika']
  await nextTick()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.phone.value?.occasion).toBe('new_song')
})

it('discovers a new invitation at midnight without another user action', async () => {
  vi.setSystemTime(new Date(2026, 11, 24, 23, 59, 55))
  const p = await mount(false)
  await vi.advanceTimersByTimeAsync(16_999)
  expect(p.phone.value).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1)
  expect(p.phone.value?.occasion).toBe('christmas')
})

it('cancels yesterday’s pending grant, releases web locks and clears timers on unmount', async () => {
  vi.setSystemTime(new Date(2026, 11, 24, 23, 59, 45))
  const release = vi.fn()
  const request = vi.fn((_key, _options, grant) => Promise.resolve(grant({})).then(release))
  Object.assign(window, { navigator: { locks: { request } } })
  const p = await mount()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(request).toHaveBeenCalledTimes(1)
  expect(p.canPresent()).toBe(true)
  expect(release).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(3000)
  expect(p.canPresent()).toBe(false)
  expect(release).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(12_000)
  expect(p.canPresent()).toBe(true)
  unmount()
  unmount = () => {}
  await nextTick()
  expect(release).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})
