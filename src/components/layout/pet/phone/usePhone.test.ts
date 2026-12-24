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
async function mount(mode: Mode, actor?: Parameters<typeof usePhone>[0]['actor'], character?: 'priestess', occasion: 'christmas' | 'outgoing' = 'christmas') {
  let model!: ReturnType<typeof usePhone>
  const app = host.createApp({ setup() {
    model = usePhone({ mode, character, occasion, actor }, exit, shown)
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
  expect(phone.unknownSignal.value).toBe(false)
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

it('keeps the chat disclosure labelled with the current connection state', async () => {
  const phone = await mount('chat')
  const ws = Socket.latest!
  expect(phone.status.value).toBe('连接中')
  ws.event({ type: 'ready' })
  expect(phone.status.value).toBe('在线')
  phone.draft.value = '你好'
  phone.submit()
  expect(phone.status.value).toBe('正在输入…')
  ws.event({ type: 'end', message: '连接已断开' })
  expect(phone.status.value).toBe('已断开')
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


it.each(['dial', 'incoming', 'chat'] as const)('does not connect an unauthenticated Priestess %s', async mode => {
  admin.isLoggedIn = false
  await mount(mode, undefined, 'priestess')
  expect(grant).not.toHaveBeenCalled()
  expect(shown).not.toHaveBeenCalled()
  expect(Socket.latest).toBeUndefined()
})

it('does not accidentally dial Nichika through an outdated service', async () => {
  const phone = await mount('dial', undefined, 'priestess')
  await phone.accept()
  expect(phone.state.value).toBe('ended')
  expect(phone.unknownSignal.value).toBe(false)
  expect(phone.notice.value).toContain('普瑞赛斯')
  expect(mic.open).not.toHaveBeenCalled()
  expect(Socket.latest).toBeUndefined()
})

it('binds the Priestess ticket before showing an incoming signal and never starts audio before acceptance', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p1', character: 'priestess', seconds: 300 }) })
  const phone = await mount('incoming', undefined, 'priestess')
  expect(shown).toHaveBeenCalledOnce()
  expect(phone.unknownSignal.value).toBe(true)
  expect(grant).toHaveBeenCalledWith('/api/nichika/access?mode=phone&character=priestess', expect.anything())
  expect(mic.open).not.toHaveBeenCalled()
  await phone.accept()
  const ws = Socket.latest!
  ws.onopen?.()
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ ticket: 'p1', occasion: 'christmas' })
  expect(phone.status.value).toContain('同步信号')
  expect(phone.unknownSignal.value).toBe(true)
  ws.event({ type: 'ready', sampleRate: 16000 })
  expect(phone.unknownSignal.value).toBe(false)
  expect(phone.status.value).toBe('00:00')
  ws.event({ type: 'end', message: '通话结束' })
  expect(phone.unknownSignal.value).toBe(false)
  phone.leave()
  expect(mic.close).toHaveBeenCalledOnce()
})

it('keeps the signal anonymous after microphone refusal', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p', character: 'priestess', seconds: 300 }) })
  mic.open.mockRejectedValueOnce(new Error('请允许使用麦克风'))
  const phone = await mount('incoming', undefined, 'priestess')
  const opening = phone.accept()
  expect(phone.state.value).toBe('opening')
  expect(phone.unknownSignal.value).toBe(true)
  await opening
  expect(phone.state.value).toBe('ended')
  expect(phone.unknownSignal.value).toBe(true)
  expect(phone.notice.value).toContain('麦克风')
  expect(Socket.latest).toBeUndefined()
})

it('does not reveal the caller through a failed ticket renewal', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p', character: 'priestess', seconds: 300 }) })
  mic.open.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 39000)))
  const phone = await mount('incoming', undefined, 'priestess')
  const opening = phone.accept()
  await vi.advanceTimersByTimeAsync(39000)
  await opening
  expect(grant).toHaveBeenCalledTimes(2)
  expect(phone.state.value).toBe('ended')
  expect(phone.unknownSignal.value).toBe(true)
  expect(phone.notice.value).not.toContain('普瑞赛斯')
  expect(Socket.latest).toBeUndefined()
})

it('keeps an interrupted handshake anonymous and ignores pre-ready speech', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p', character: 'priestess', seconds: 300 }) })
  const phone = await mount('incoming', undefined, 'priestess')
  await phone.accept()
  const ws = Socket.latest!
  ws.onmessage?.({ data: new ArrayBuffer(16) })
  ws.event({ type: 'done', text: '普瑞赛斯', pose: 'smile3' })
  expect(mic.play).not.toHaveBeenCalled()
  expect(phone.live.value).toBe('')
  ws.event({ type: 'end', message: '连接失败' })
  expect(phone.state.value).toBe('ended')
  expect(phone.unknownSignal.value).toBe(true)
})

it('uses the Priestess text route and clears expression timing on new messages', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p2', character: 'priestess', seconds: 300 }) })
  const phone = await mount('chat', undefined, 'priestess')
  expect(phone.unknownSignal.value).toBe(false)
  expect(grant).toHaveBeenCalledWith('/api/nichika/access?mode=chat&character=priestess', expect.anything())
  const ws = Socket.latest!
  ws.onopen?.()
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ ticket: 'p2' })
  ws.event({ type: 'ready' })
  phone.draft.value = '在吗'
  phone.submit()
  ws.event({ type: 'done', text: '我一直都在。', pose: 'smile3' })
  expect(phone.textSpeech.value).toBe(true)
  expect(phone.expression.value).toBe('smile3')
  phone.draft.value = '我听见了。'
  phone.submit()
  expect(phone.textSpeech.value).toBe(false)
  expect(phone.expression.value).toBe('think1')
  expect(mic.open).not.toHaveBeenCalled()
})

it('opens a neutral incoming signal for a local preview, without a holiday or microphone before acceptance', async () => {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p3', character: 'priestess', seconds: 300 }) })
  const phone = await mount('dial', undefined, 'priestess', 'outgoing')
  expect(phone.unknownSignal.value).toBe(false)
  phone.previewRing()
  expect(phone.unknownSignal.value).toBe(true)
  expect(phone.ringing.value).toBe(true)
  expect(shown).not.toHaveBeenCalled()
  expect(mic.open).not.toHaveBeenCalled()
  await phone.accept()
  const ws = Socket.latest!
  ws.onopen?.()
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ ticket: 'p3', occasion: 'signal' })
  expect(phone.unknownSignal.value).toBe(true)
  ws.event({ type: 'ready' })
  expect(phone.unknownSignal.value).toBe(false)
  ws.event({ type: 'done', text: 'もしもし。', translation: '喂。', pose: 'smile3' })
  expect(phone.expression.value).toBe('smile3')
  await vi.advanceTimersByTimeAsync(2000)
  expect(phone.expression.value).toBe('wait')
})
