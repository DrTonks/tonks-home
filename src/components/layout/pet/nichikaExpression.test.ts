import { afterEach, expect, it, vi } from 'vitest'
import { delivery, readCue, speakLine } from './nichikaExpression'
import { shallowRef, nextTick } from 'vue'
import { captionActing, voiceBeats } from './nichikaActing'
import { stageTap } from './nichikaLife'
import type { WelcomeActor } from '../welcome/actor'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('pouts on protest, closes flat on a wry line and never interprets arbitrary actions', () => {
  expect(delivery('n_angry')).toEqual(['think2', 'anger', 'rebellion1'])
  expect(delivery('n_flat')).toEqual(['wait2', 'rebellion', 'rebellion1'])
  expect(delivery('unknown')).toEqual(['wait', 'wait'])
  expect(readCue({ emotion: 'constructor', intensity: 1 })).toBeUndefined()
  expect(readCue({ emotion: 'sad', intensity: 2, emoji_id: 'n_moved' })?.expression)
    .toEqual(['sad1', 'sad', 'sad'])
})

it.each([
  ['smile2', 'smile', 'excite'],
  ['smile1', 'smile', 'wait'],
  ['close2', 'anger', 'anger1'],
  ['close3', 'anger', 'anger2'],
] as const)('opens the eyes after %s without changing stance or reviving a cancelled face', (face, lip, rest) => {
  vi.useFakeTimers()
  const model = { pose: vi.fn(), speaking: vi.fn(), expression: vi.fn() }
  const pose = ['anger1', lip, face] as const
  const cursor = shallowRef({ end: 8, talking: false, done: true })
  const start = () => speakLine(model as unknown as WelcomeActor, cursor, [...pose], [])
  const cancel = start()
  vi.advanceTimersByTime(489)
  expect(model.pose.mock.calls).toEqual([[...pose]])
  expect(model.expression).not.toHaveBeenCalled()
  cancel()
  vi.advanceTimersByTime(2000)
  expect(model.expression).not.toHaveBeenCalled()
  const finish = start()
  vi.advanceTimersByTime(490)
  expect(model.expression).toHaveBeenLastCalledWith(lip, rest)
  expect(model.pose).toHaveBeenCalledTimes(2)
  finish()
})

it('ignores a matching title and times a pair of AI shifts against the review text', () => {
  const prefix = '有人推荐了《这么晚还不睡。》。'
  const line = '🌙这么晚还不睡。又熬夜了吗，你也真是的。今天也辛苦啦。'
  const changes = [
    { after: '这么晚还不睡。', emotion: 'annoyed', intensity: 1 },
    { after: '你也真是的。', emotion: 'happy', intensity: 2 },
  ]
  const cue = { emotion: 'curious', intensity: 1, changes }
  const full = prefix + line
  expect(readCue(cue, full, prefix.length)?.turns).toEqual([
    { at: full.indexOf('又'), lip: 'anger', face: 'rebellion1' },
    { at: full.indexOf('今天'), lip: 'smile', face: 'excite' },
  ])
  for (const after of ['不睡', '找不到。', '怎么。', '这么晚还不睡。 ']) {
    expect(readCue({ ...cue, changes: [{ ...changes[0], after }] }, line)?.turns).toEqual([])
  }
  expect(readCue(cue, line + line)?.turns).toEqual([])
  expect(readCue({ ...cue, changes: [...changes, {}] }, line)?.turns).toEqual([])
  expect(readCue({ ...cue, changes: [{ ...changes[0], emotion: 'constructor' }] }, line)?.turns).toEqual([])
})

it('lets the recorded pause override fast subtitles without lifting the arms again', async () => {
  const model = { pose: vi.fn(), speaking: vi.fn(), expression: vi.fn() }
  const text = '回来啦。……我可没在等你哦？'
  const { initial, turns } = captionActing('back_wry', text, ['shy1', 'shy'])!
  expect(turns[0]?.at).toBe(text.indexOf('我'))
  const score = voiceBeats.back_wry!
  const beat = shallowRef(score[0])
  const cursor = shallowRef({ end: 0, talking: false, done: false })
  const stop = speakLine(model as unknown as WelcomeActor, cursor, initial, turns, beat)
  cursor.value = { end: text.length, talking: false, done: true }
  await nextTick()
  expect(model.expression).not.toHaveBeenCalled()
  beat.value = score[1]
  await nextTick()
  beat.value = score[2]
  await nextTick()
  expect(model.pose).toHaveBeenCalledExactlyOnceWith('shy1', 'smile', 'excite')
  expect(model.expression.mock.calls).toEqual([['wait', 'shy'], ['rebellion', 'rebellion1']])
  stop()
})

it('changes a mock pout into a smile at the written break and leaves the arms alone', async () => {
  vi.useFakeTimers()
  const model = { pose: vi.fn(), speaking: vi.fn(), expression: vi.fn() }
  const cursor = shallowRef({ end: 0, talking: false, done: false })
  const hit = stageTap('annoyed', '……哼。就许你戳我呀？', 'n_angry', ['anger1', 'anger', 'close3'])
  const stop = speakLine(model as unknown as WelcomeActor, cursor, hit.expression, hit.turns)
  cursor.value = { end: 3, talking: true, done: false }
  await nextTick()
  vi.advanceTimersByTime(3000)
  expect(model.expression).not.toHaveBeenCalled()
  cursor.value = { end: 4, talking: false, done: false }
  await nextTick()
  expect(model.expression).toHaveBeenLastCalledWith('smile', 'excite')
  expect(model.speaking).toHaveBeenLastCalledWith(false)
  expect(hit.sticker).toBe('n_cheer')
  cursor.value = { end: 5, talking: true, done: false }
  await nextTick()
  expect(model.speaking).toHaveBeenLastCalledWith(true)
  expect(model.pose.mock.calls).toEqual([['anger1', 'anger', 'close3']])
  stop()
  cursor.value = { end: 6, talking: true, done: false }
  await nextTick()
  expect(model.speaking).toHaveBeenLastCalledWith(false)
})
