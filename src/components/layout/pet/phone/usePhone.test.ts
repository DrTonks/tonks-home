import { createRenderer, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { usePhone, type Mode } from './usePhone'

const admin = reactive({ isLoggedIn: true, secret: 'test' })
const music = { isPlaying: true, currentStreamUrl: 'a.mp3', phoneActive: false, cancelResume: false }
const mic = {
  open: vi.fn(), close: vi.fn(), setOutputRate: vi.fn(), interrupt: vi.fn(), play: vi.fn(),
  onFrame: vi.fn(), setMuted: vi.fn(), remainingMs: 0, get isPlaying() { return this.remainingMs > 0 },
  voiceEnd: 0, get voiceRemainingMs() { return Math.max(0, this.voiceEnd - performance.now()) },
}
vi.mock('@/stores/admin', () => ({ useAdminStore: () => admin }))
vi.mock('@/stores/music', () => ({ useMusicStore: () => music }))
vi.mock('./audio', () => ({ PhoneAudio: class { constructor(onFrame: typeof mic.onFrame) { mic.onFrame = onFrame; return mic } } }))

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
  bufferedAmount = 0
  send = vi.fn()
  close = vi.fn()
  onopen?: () => void
  onmessage?: (e: { data: unknown }) => void
  readonly url: URL
  constructor(url: URL) { Socket.latest = this; this.url = url }
  event(data: object) { this.onmessage?.({ data: JSON.stringify(data) }) }
}
let unmount: () => void
async function mount(mode: Mode, actor?: Parameters<typeof usePhone>[0]['actor'], character?: 'priestess', occasion: 'christmas' | 'outgoing' = 'christmas', cameo?: Parameters<typeof usePhone>[0]['cameo']) {
  let model!: ReturnType<typeof usePhone>
  const app = host.createApp({ setup() {
    model = usePhone({ mode, character, occasion, actor, cameo }, exit, shown)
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
  mic.voiceEnd = mic.remainingMs = 0
  mic.interrupt.mockImplementation(() => { mic.voiceEnd = mic.remainingMs = 0 })
  mic.play.mockReturnValue(true)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  Socket.latest = undefined
  admin.isLoggedIn = true
  admin.secret = 'test'
  music.isPlaying = false
  music.phoneActive = music.cancelResume = false
  music.currentStreamUrl = 'a.mp3'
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


it.each(['dial', 'incoming'] as const)('does not connect an unauthenticated Priestess %s', async mode => {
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

it.each([undefined, 'priestess'] as const)('waits for audible completion, listens and reacts to silence for %s', async character => {
  if (character) grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p', character, seconds: 300 }) })
  const actor = { pose: vi.fn(), speaking: vi.fn(), setVocalTrack: vi.fn(), glance: vi.fn() }
  const model = character ? undefined : actor as unknown as Parameters<typeof usePhone>[0]['actor']
  const phone = await mount('dial', model, character)
  await phone.accept()
  const ws = Socket.latest!
  ws.event({ type: 'ready', silenceAware: true })
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ type: 'presence', muted: false, hidden: false })
  ws.event({ type: 'thinking' })
  expect(phone.expression.value).toBe('think1')
  ws.onmessage?.({ data: new ArrayBuffer(16) })
  expect(phone.expression.value).toBe('smile1')
  ws.event({ type: 'done', text: 'おはよう', translation: '早上好', pose: 'smile3' })
  await vi.advanceTimersByTimeAsync(2100)
  expect(phone.expression.value).toBe('smile3')
  mic.remainingMs = 3000
  ws.event({ type: 'playback_end', replyId: 'r0' })
  await vi.advanceTimersByTimeAsync(3000)
  expect(ws.send).toHaveBeenCalledOnce()
  expect(phone.expression.value).toBe('smile3')
  mic.remainingMs = 0
  await vi.advanceTimersByTimeAsync(3000)
  expect(JSON.parse(ws.send.mock.calls[1][0])).toEqual({ type: 'played', replyId: 'r0' })
  expect(phone.expression.value).toBe('wait')
  ws.event({ type: 'quiet' })
  expect(phone.expression.value).toBe(character ? 'think2' : 'think1')
  ws.event({ type: 'listening' })
  if (character) expect(phone.expression.value).toBe('smile1')
  else expect(actor.glance).toHaveBeenCalledWith('yes')
  ws.event({ type: 'thinking', followup: true })
  ws.event({ type: 'text', delta: 'あの' })
  expect(phone.live.value).toBe('あの')
  expect(phone.translated.value).toBe('')
  await vi.advanceTimersByTimeAsync(2000)
  expect(phone.expression.value).toBe('think1')
  expect(ws.send).toHaveBeenCalledTimes(2)
})

it('suppresses quiet gestures while muted or hidden and forgets presence on hangup', async () => {
  const phone = await mount('dial')
  await phone.accept()
  const ws = Socket.latest!
  ws.event({ type: 'ready', silenceAware: true })
  ws.event({ type: 'quiet' })
  phone.toggleMic()
  expect(mic.setMuted).toHaveBeenCalledWith(true)
  expect(phone.expression.value).toBe('wait')
  ws.event({ type: 'quiet' })
  expect(phone.expression.value).toBe('wait')
  Object.assign(document, { hidden: true })
  document.dispatchEvent(new Event('visibilitychange'))
  phone.toggleMic()
  ws.event({ type: 'quiet' })
  expect(phone.expression.value).toBe('wait')
  Object.assign(document, { hidden: false })
  document.dispatchEvent(new Event('visibilitychange'))
  phone.leave()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(ws.send.mock.calls.map(([data]) => JSON.parse(data))).toEqual([
    { type: 'presence', muted: false, hidden: false },
    { type: 'presence', muted: true, hidden: false },
    { type: 'presence', muted: true, hidden: true },
    { type: 'presence', muted: false, hidden: true },
    { type: 'presence', muted: false, hidden: false },
  ])
})

async function openLive(character?: 'priestess') {
  if (character) grant.mockResolvedValueOnce({ ok: true, json: async () => ({ ticket: 'p', character, seconds: 300 }) })
  const actor = { pose: vi.fn(), speaking: vi.fn(), setVocalTrack: vi.fn(), glance: vi.fn(), cancelGlance: vi.fn() }
  const phone = await mount('dial', character ? undefined : actor as unknown as Parameters<typeof usePhone>[0]['actor'], character)
  await phone.accept()
  const ws = Socket.latest!
  ws.event({ type: 'ready', silenceAware: true })
  ws.event({ type: 'interrupt' })
  return { phone, ws, actor }
}

function sendPhrase(soft = false) {
  for (let i = 0; i < 54; i++) {
    const level = i >= 50 ? 0 : soft && i >= 42 ? 900 : i % 2 === 0 ? 1800 : 3600
    vi.advanceTimersByTime(40)
    mic.onFrame(new Int16Array(640).fill(level).buffer)
  }
}

it.each([false, true])('lets the playlist advance in the dial preview, connected=%s', async connect => {
  music.isPlaying = true
  const phone = await mount('dial')
  expect(music.phoneActive).toBe(false)
  expect(music.isPlaying).toBe(true)
  music.currentStreamUrl = 'next-track.mp3'
  if (connect) {
    await phone.accept()
    expect(music.phoneActive).toBe(true)
    expect(music.isPlaying).toBe(false)
  }
  phone.leave()
  expect(music.phoneActive).toBe(false)
  expect(music.isPlaying).toBe(true)
  expect(music.currentStreamUrl).toBe('next-track.mp3')
})

it.each(['cancel', 'another performance'])('releases phone focus without resuming after %s', async action => {
  music.isPlaying = true
  const phone = await mount('dial')
  expect(music.phoneActive).toBe(false)
  await phone.accept()
  expect(music.phoneActive).toBe(true)
  expect(music.isPlaying).toBe(false)
  if (action === 'cancel') music.cancelResume = true
  else music.currentStreamUrl = 'alternate.mp3'
  phone.leave()
  expect(music.phoneActive).toBe(false)
  expect(music.isPlaying).toBe(false)
  expect(music.cancelResume).toBe(false)
})

it.each([undefined, 'priestess'] as const)('uses only confirmed long pauses and removes the action on thinking (%s)', async character => {
  const { phone, ws, actor } = await openLive(character)
  sendPhrase()
  expect(phone.expression.value).toBe('wait')
  expect(actor.glance).not.toHaveBeenCalled()
  ws.event({ type: 'listening' })
  sendPhrase()
  if (character) expect(phone.expression.value).toBe('think1')
  else expect(actor.glance.mock.calls).toEqual([['yes'], ['eye_right']])
  const sent = ws.send.mock.calls.slice(1).map(([frame]) => frame)
  expect(sent).toHaveLength(108)
  expect(sent.every(frame => frame instanceof ArrayBuffer && frame.byteLength === 1280)).toBe(true)
  expect(new Int16Array(sent[0])[0]).toBe(1800)
  ws.event({ type: 'thinking' })
  if (!character) expect(actor.cancelGlance).toHaveBeenCalledTimes(2)
  sendPhrase(true)
  expect(phone.expression.value).toBe('think1')
  expect(ws.send.mock.calls.filter(([packet]) => typeof packet === 'string')).toHaveLength(1)
})

it('recognizes a new phrase when an old gateway drops the previous listening_end', async () => {
  const { ws, actor } = await openLive()
  ws.event({ type: 'listening' })
  sendPhrase()
  expect(actor.glance.mock.calls.at(-1)).toEqual(['eye_right'])
  for (let i = 0; i < 170; i++) {
    vi.advanceTimersByTime(40)
    mic.onFrame(new ArrayBuffer(1280))
  }
  ws.event({ type: 'listening' })
  sendPhrase(true)
  expect(actor.glance.mock.calls.at(-1)).toEqual(['eye_left'])
})

it.each([undefined, 'priestess'] as const)('respects cooldown even across adjacent transcripts (%s)', async character => {
  const { phone, ws, actor } = await openLive(character)
  for (const turn of [0, 1, 2]) {
    ws.event({ type: 'listening' })
    sendPhrase(true)
    if (character) expect(phone.expression.value).toBe(turn === 1 ? 'wait' : 'smile2')
    else expect(actor.glance.mock.calls.filter(([x]) => x === 'eye_left')).toHaveLength(turn === 2 ? 2 : 1)
    ws.event({ type: 'listening_end' })
    if (turn === 1) vi.advanceTimersByTime(2200)
  }
  expect(phone.expression.value).toBe('wait')
})

it.each(['mute', 'hidden', 'gap', 'backpressure', 'dropped', 'playback', 'hangup'])('discards stale cadence after %s', async reason => {
  const { phone, ws, actor } = await openLive()
  ws.event({ type: 'listening' })
  expect(actor.glance).toHaveBeenCalledOnce()
  if (reason === 'mute') {
    phone.toggleMic()
    phone.toggleMic()
  } else if (reason === 'hidden') {
    for (const hidden of [true, false]) {
      Object.assign(document, { hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }
  } else if (reason === 'gap') vi.advanceTimersByTime(500)
  else if (reason === 'backpressure') {
    ws.bufferedAmount = 16001
    mic.onFrame(new ArrayBuffer(1280))
    ws.bufferedAmount = 0
  } else if (reason === 'dropped') ws.event({ type: 'listening_end' })
  else if (reason === 'playback') ws.onmessage?.({ data: new ArrayBuffer(1280) })
  else phone.leave()
  sendPhrase()
  expect(actor.cancelGlance).toHaveBeenCalledOnce()
  expect(actor.glance).toHaveBeenCalledOnce()
})

it.each([undefined, 'priestess'] as const)('distinguishes a real interruption in either order from a normal turn (%s)', async character => {
  const { phone, ws } = await openLive(character)
  for (const order of [['listening', 'interrupt'], ['interrupt', 'listening']]) {
    mic.remainingMs = 900
    mic.voiceEnd = performance.now() + 900
    for (const type of order) ws.event({ type })
    expect(phone.expression.value).toBe(character ? 'think1' : 'surp1')
    vi.advanceTimersByTime(1000)
    expect(phone.expression.value).toBe('wait')
    ws.event({ type: 'interrupt' })
    expect(phone.expression.value).toBe('wait')
  }
})

it('never acknowledges interrupted or abandoned playback', async () => {
  const phone = await mount('dial')
  await phone.accept()
  const ws = Socket.latest!
  ws.event({ type: 'ready', silenceAware: true })
  mic.remainingMs = 700
  ws.event({ type: 'done', text: 'a', translation: '甲', pose: 'smile3' })
  ws.event({ type: 'playback_end', replyId: 'r1' })
  ws.event({ type: 'interrupt' })
  expect(phone.expression.value).toBe('wait')
  expect(phone.live.value).toBe('')
  expect(mic.interrupt).toHaveBeenCalledOnce()
  mic.remainingMs = 0
  ws.event({ type: 'thinking' })
  await vi.advanceTimersByTimeAsync(1000)
  expect(phone.expression.value).toBe('think1')
  mic.remainingMs = 700
  ws.event({ type: 'done', text: 'b', translation: '乙', pose: 'smile1' })
  ws.event({ type: 'playback_end', replyId: 'r2' })
  phone.leave()
  mic.remainingMs = 0
  await vi.advanceTimersByTimeAsync(1000)
  expect(ws.send).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('never sends control messages to legacy audio gateways, even after a long line', async () => {
  const phone = await mount('dial')
  await phone.accept()
  const ws = Socket.latest!
  ws.event({ type: 'ready' })
  phone.toggleMic()
  document.dispatchEvent(new Event('visibilitychange'))
  ws.event({ type: 'thinking' })
  mic.play.mockReturnValueOnce(false)
  ws.onmessage?.({ data: new ArrayBuffer(1280) })
  expect(phone.expression.value).toBe('think1')
  // The old gateway feeds zero PCM forever. The queue never drains.
  mic.remainingMs = 240
  mic.voiceEnd = performance.now() + 2500
  ws.event({ type: 'done', text: 'a', translation: '甲', pose: 'smile3' })
  await vi.advanceTimersByTimeAsync(2000)
  expect(phone.expression.value).toBe('smile3')
  await vi.advanceTimersByTimeAsync(600)
  expect(mic.isPlaying).toBe(true)
  expect(phone.expression.value).toBe('wait')
  expect(ws.send).not.toHaveBeenCalled()
})

function asVisitor() {
  admin.isLoggedIn = false
  admin.secret = ''
}

function guestGrant(character = 'nichika', remaining = 3) {
  grant.mockResolvedValueOnce({ ok: true, json: async () => ({
    ticket: 'guest-ticket', character, remaining, limit: 5,
  }) })
}

it('uses a shared opaque visitor ID, a role-specific guest grant and only the guest chat socket', async () => {
  asVisitor()
  const storage = new Map()
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) })
  const ids = []
  for (const character of [undefined, 'priestess'] as const) {
    if (character) unmount()
    guestGrant(character)
    const model = await mount('chat', undefined, character)
    const [url, request] = grant.mock.calls.at(-1)!
    expect(url).toBe('/api/nichika/guest-access?mode=chat&character=' + (character ?? 'nichika'))
    expect(request.credentials).toBe('omit')
    expect(request.headers).toEqual({ 'X-Visitor-Id': expect.stringMatching(/^[a-f0-9]{32}$/) })
    ids.push(request.headers['X-Visitor-Id'])
    expect(model.ready.value).toBe(false)
    const ws = Socket.latest!
    expect(ws.url.pathname).toBe('/api/nichika/guest-chat')
    ws.onopen?.()
    expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ ticket: 'guest-ticket' })
    ws.event({ type: 'ready', remaining: 2 })
    expect(model.remaining.value).toBe(2)
    expect(model.dailyLimit.value).toBe(5)
    expect(model.maxLength).toBe(200)
    expect(model.ready.value).toBe(true)
    await model.accept()
    model.previewRing()
    expect(model.state.value).toBe('chat')
    expect(mic.open).not.toHaveBeenCalled()
  }
  expect(storage.size).toBe(1)
  expect(ids[1]).toBe(ids[0])
})

it('preserves a visitor’s final reply when the guest quota is exhausted', async () => {
  asVisitor()
  guestGrant('nichika', 1)
  const model = await mount('chat')
  const ws = Socket.latest!
  ws.event({ type: 'ready', remaining: 1 })
  model.draft.value = '一'.repeat(201)
  model.submit()
  expect(ws.send).not.toHaveBeenCalled()
  model.draft.value = '晚安'
  model.submit()
  expect(model.draft.value).toBe('')
  expect(ws.send).toHaveBeenCalledOnce()
  ws.event({ type: 'text', delta: '做个' })
  ws.event({ type: 'done', pose: 'smile1', text: '做个好梦。', remaining: 0 })
  model.draft.value = '下一条'
  model.submit()
  expect(ws.send).toHaveBeenCalledOnce()
  ws.event({ type: 'end', remaining: 0, message: '今天聊完啦' })
  expect(model.notice.value).toBe('今天聊完啦')
  expect(model.remaining.value).toBe(0)
  expect(model.state.value).toBe('ended')
  expect(model.messages.value.map(m => m.text)).toEqual(['晚安', '做个好梦。'])
  expect(model.textSpeech.value).toBe(true)
  expect(model.expression.value).toBe('smile1')
  expect(ws.close).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(600)
  expect(model.textSpeech.value).toBe(false)
  expect(model.expression.value).toBe('wait')
  expect(exit).not.toHaveBeenCalled()
})

it('uses authoritative retry quota, keeps a newer draft and disconnects on login', async () => {
  asVisitor()
  guestGrant()
  const model = await mount('chat')
  const ws = Socket.latest!
  ws.event({ type: 'ready', remaining: 3 })
  model.draft.value = '还在吗？'
  model.submit()
  model.draft.value = '我还有件事想说'
  ws.event({ type: 'retry', message: '请重试', remaining: 2 })
  expect(model.remaining.value).toBe(2)
  expect(model.pending.value).toBe(false)
  expect(model.draft.value).toBe('我还有件事想说')
  expect(model.messages.value).toHaveLength(0)
  admin.secret = 'logged-in'
  expect(ws.close).toHaveBeenCalledOnce()
  expect(exit).toHaveBeenCalledOnce()
  expect(grant).toHaveBeenCalledOnce()
})

it.each([403, 409, 429, 503])('keeps guest access error %i local without admin fallback', async status => {
  asVisitor()
  grant.mockResolvedValueOnce({ ok: false, status, json: async () => ({ message: '访客提示' }) })
  const model = await mount('chat')
  expect(model.notice.value).toBe('访客提示')
  expect(model.state.value).toBe('ended')
  expect(grant).toHaveBeenCalledOnce()
  expect(Socket.latest).toBeUndefined()
  expect(mic.open).not.toHaveBeenCalled()
})

it('rejects mismatched guest tickets without connecting', async () => {
  asVisitor()
  guestGrant('priestess')
  const model = await mount('chat')
  expect(model.state.value).toBe('ended')
  expect(Socket.latest).toBeUndefined()
})

it('does not open a late guest ticket after the identity changes', async () => {
  asVisitor()
  let resolve!: (response: object) => void
  grant.mockReturnValueOnce(new Promise(response => { resolve = response }))
  await mount('chat')
  admin.secret = 'now-admin'
  resolve({ ok: true, json: async () => ({ ticket: 'late', character: 'nichika', remaining: 5, limit: 5 }) })
  await vi.advanceTimersByTimeAsync(0)
  expect(Socket.latest).toBeUndefined()
  expect(exit).toHaveBeenCalledOnce()
})

it('keeps both the failed last turn and the server quota notice when retry is followed by end', async () => {
  asVisitor()
  guestGrant('nichika', 1)
  const model = await mount('chat')
  const ws = Socket.latest!
  ws.event({ type: 'ready', remaining: 1 })
  model.draft.value = '最后一条'
  model.submit()
  ws.event({ type: 'retry', message: '这条没回复成功，已计入今天的额度。', remaining: 0 })
  ws.event({ type: 'end', message: '明天再来吧。', remaining: 0 })
  expect(model.notice.value).toBe('这条没回复成功，已计入今天的额度。 明天再来吧。')
  expect(model.state.value).toBe('ended')
  expect(model.draft.value).toBe('最后一条')
  expect(model.messages.value).toHaveLength(0)
})

it('shows a local error instead of a network exception when guest access is offline', async () => {
  asVisitor()
  grant.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const model = await mount('chat')
  expect(model.notice.value).toBe('访客聊天暂不可用，请稍后再试')
  expect(model.state.value).toBe('ended')
  expect(Socket.latest).toBeUndefined()
})

it('cancels the final speech timer when leaving and never takes the actor back from the desktop', async () => {
  asVisitor()
  guestGrant('nichika', 1)
  const actor = { pose: vi.fn(), speaking: vi.fn(), setVocalTrack: vi.fn() }
  const model = await mount('chat', actor as unknown as Parameters<typeof usePhone>[0]['actor'])
  const ws = Socket.latest!
  ws.event({ type: 'ready', remaining: 1 })
  model.draft.value = '明天见'
  model.submit()
  ws.event({ type: 'done', pose: 'smile3', text: '嗯，明天见！', remaining: 0 })
  ws.event({ type: 'end', remaining: 0, message: '已经聊完啦' })
  expect(actor.speaking).toHaveBeenLastCalledWith(true)
  model.leave()
  expect(actor.speaking).toHaveBeenLastCalledWith(false)
  actor.pose.mockClear()
  actor.speaking.mockClear()
  await vi.advanceTimersByTimeAsync(5000)
  expect(actor.pose).not.toHaveBeenCalled()
  expect(actor.speaking).not.toHaveBeenCalled()
  expect(ws.close).toHaveBeenCalledOnce()
})

it.each([0, 1])('provides scene hints only on supported Priestess chat sessions (%i)', async capability => {
  asVisitor()
  guestGrant('priestess')
  const scene = { stage: 1, duration: 0, interaction: 'badge', music: 'quiet', weather: 99 } as const
  const model = await mount('chat', undefined, 'priestess', 'outgoing', () => scene)
  const ws = Socket.latest!
  ws.event({ type: 'ready', cameo: capability, remaining: 4 })
  expect(ws.send).not.toHaveBeenCalled()
  model.draft.value = '那张照片呢？'
  model.submit()
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({
    text: '那张照片呢？', ...(capability ? { cameo: scene } : {}),
  })
  expect(mic.open).not.toHaveBeenCalled()
})
