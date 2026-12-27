import { afterEach, expect, it, vi } from 'vitest'
import { delivery, readCue, speakLine } from './nichikaExpression'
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
  vi.stubGlobal('window', { setTimeout })
  const model = { pose: vi.fn(), speaking: vi.fn() }
  const pose = ['anger1', lip, face] as const
  const start = () => speakLine(model as unknown as WelcomeActor, '还真拿你没办法。', [...pose])
  const cancel = start()
  vi.advanceTimersByTime(1000)
  expect(model.pose.mock.calls).toEqual([[...pose]])
  expect(model.speaking).toHaveBeenLastCalledWith(false)
  cancel()
  vi.advanceTimersByTime(2000)
  expect(model.pose).toHaveBeenCalledTimes(1)
  start()
  vi.advanceTimersByTime(2000)
  expect(model.pose).toHaveBeenLastCalledWith('anger1', lip, rest)
})

it('pauses on punctuation and cancels delayed mouth commands on interruption', () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { setTimeout })
  const model = { pose: vi.fn(), speaking: vi.fn(), cancelGlance: vi.fn() }
  const interrupt = speakLine(model as unknown as WelcomeActor, '等一下，你有在听吗？', delivery('n_flat'))
  expect(model.pose).toHaveBeenCalledTimes(1)
  expect(model.speaking).not.toHaveBeenCalled()
  vi.advanceTimersByTime(650)
  expect(model.speaking.mock.calls.flat()).toEqual([true, false, true])
  interrupt()
  vi.advanceTimersByTime(3000)
  expect(model.speaking.mock.calls.flat()).toEqual([true, false, true, false])
})
