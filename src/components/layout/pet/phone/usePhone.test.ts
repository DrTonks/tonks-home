import { createRenderer } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePhone, type Mode } from './usePhone'

const admin = { isLoggedIn: true, secret: 'test' }
const music = { isPlaying: true, currentSong: { filename: 'a' } }
const mic = { open: vi.fn(), close: vi.fn(), setOutputRate: vi.fn(), interrupt: vi.fn(), play: vi.fn() }
vi.mock('@/stores/admin', () => ({ useAdminStore: () => admin }))
vi.mock('@/stores/music', () => ({ useMusicStore: () => music }))
vi.mock('./audio', () => ({ PhoneAudio: class { constructor() { return mic } } }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const grant = vi.fn()
const exit = vi.fn()
const shown = vi.fn()
class Socket {
  static latest?: Socket
  readyState = 1
  send = vi.fn()
  close = vi.fn()
  onopen?: () => void
  onmessage?: (e: { data: unknown }) => void
  constructor() { Socket.latest = this }
  event(data: object) { this.onmessage?.({ data: JSON.stringify(data) }) }
}
let unmount: () => void
async function mount(mode: Mode, actor?: Parameters<typeof usePhone>[0]['actor']) {
  let model!: ReturnType<typeof usePhone>
  const app = host.createApp({ setup() {
    model = usePhone({ mode, occasion: 'christmas', actor }, exit, shown)
    return () => null
  } })
  app.mount({})
  unmount = () => app.unmount()
  await vi.advanceTimersByTimeAsync(0)
  return model
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
  vi.clearAllMocks()
  Socket.latest = undefined
  admin.isLoggedIn = true
  music.isPlaying = false
  let n = 0
  grant.mockImplementation(async () => ({ ok: true, json: async () => ({ ticket: 't' + ++n, seconds: 300 }) }))
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, setInterval }))
  vi.stubGlobal('location', new URL('http://localhost'))
  vi.stubGlobal('fetch', grant)
  vi.stubGlobal('WebSocket', Socket)
})
afterEach(() => { unmount(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('never opens a mic or voice socket for a missed incoming call', async () => {
  const phone = await mount('incoming')
  expect(shown).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(28000)
  await phone.accept()
  expect(exit).toHaveBeenCalledOnce()
  expect(mic.open).not.toHaveBeenCalled()
  expect(Socket.latest).toBeUndefined()
  expect(music.isPlaying).toBe(false)
})

it('requires admin even if the phone component is mounted directly', async () => {
  admin.isLoggedIn = false
  const phone = await mount('dial')
  await phone.accept()
  expect(grant).not.toHaveBeenCalled()
  expect(mic.open).not.toHaveBeenCalled()
  expect(exit).toHaveBeenCalledOnce()
})

it('renews an expiring ticket after slow mic permission, stops once and resumes music', async () => {
  const phone = await mount('incoming')
  music.isPlaying = true
  await vi.advanceTimersByTimeAsync(24000)
  mic.open.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 23000)))
  const accepted = phone.accept()
  expect(mic.open).toHaveBeenCalledOnce()
  expect(music.isPlaying).toBe(false)
  await vi.advanceTimersByTimeAsync(23000)
  await accepted
  expect(grant).toHaveBeenCalledTimes(2)
  const ws = Socket.latest!
  ws.onopen?.()
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ ticket: 't2', occasion: 'christmas' })
  ws.event({ type: 'ready', sampleRate: 24000 })
  expect(mic.setOutputRate).toHaveBeenCalledWith(24000)
  ws.event({ type: 'interrupt' })
  expect(mic.interrupt).toHaveBeenCalledOnce()
  phone.leave()
  await phone.accept()
  expect(mic.open).toHaveBeenCalledOnce()
  expect(ws.close).toHaveBeenCalledOnce()
  expect(mic.close).toHaveBeenCalledOnce()
  expect(music.isPlaying).toBe(true)
})

it('retains a draft if a previous turn fails', async () => {
  const phone = await mount('chat')
  const ws = Socket.latest!
  ws.event({ type: 'ready' })
  phone.draft.value = '今天练歌吗'
  phone.submit()
  phone.draft.value = '我也想学'
  ws.event({ type: 'retry', message: '请稍后重试' })
  expect(phone.messages.value).toHaveLength(0)
  expect(phone.draft.value).toBe('我也想学')
  expect(mic.open).not.toHaveBeenCalled()
})

it('does not present an unsolicited phone if the server refuses it', async () => {
  grant.mockResolvedValueOnce({ ok: false, status: 429 })
  const model = { pose: vi.fn(), speaking: vi.fn(), setVocalTrack: vi.fn() }
  await mount('incoming', model as unknown as Parameters<typeof usePhone>[0]['actor'])
  expect(model.pose).not.toHaveBeenCalled()
  expect(model.setVocalTrack).not.toHaveBeenCalled()
  expect(shown).not.toHaveBeenCalled()
  expect(exit).toHaveBeenCalledOnce()
  expect(mic.open).not.toHaveBeenCalled()
})

it('times out a stalled ticket body without ever ringing', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: () => new Promise(() => {}) })
  await mount('incoming')
  await vi.advanceTimersByTimeAsync(7001)
  expect(shown).not.toHaveBeenCalled()
  expect(exit).toHaveBeenCalledOnce()
  expect(mic.open).not.toHaveBeenCalled()
})

it('does not interrupt music that started during authorization', async () => {
  music.isPlaying = true
  await mount('incoming')
  expect(shown).not.toHaveBeenCalled()
  expect(exit).toHaveBeenCalledOnce()
  expect(music.isPlaying).toBe(true)
})


it('requires a separate admin ticket even for text-only chat', async () => {
  await mount('chat')
  expect(grant).toHaveBeenCalledWith('/api/nichika/access?mode=chat', expect.objectContaining({
    headers: { 'X-Admin-Secret': 'test' }, method: 'POST', credentials: 'omit',
  }))
  const ws = Socket.latest!
  ws.onopen?.()
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ ticket: 't1' })
})

it('never opens a chat socket when admin authorization fails', async () => {
  grant.mockResolvedValueOnce({ ok: false, status: 403 })
  await mount('chat')
  expect(Socket.latest).toBeUndefined()
  expect(mic.open).not.toHaveBeenCalled()
})
