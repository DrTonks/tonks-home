import { expect, it } from 'vitest'
import { createHeadMotion, type HeadGesture } from './headMotion'

it('returns every gesture to the authored pose at different frame rates', () => {
  for (const fps of [24, 60]) {
    for (const gesture of ['curious', 'warm', 'listen', 'beat'] as HeadGesture[]) {
      const h = createHeadMotion()
      h.cue(gesture, -1)
      const trace = Array.from({ length: fps * 3 }, () => h.step(1 / fps, 0))
      expect(Math.min(...trace)).toBeLessThan(-2)
      expect(Math.max(...trace)).toBe(0)
      expect(trace.at(-1)).toBe(0)
    }
  }
})

it('limits an existing tilt, blends interruptions and releases without snapping', () => {
  const h = createHeadMotion()
  h.cue('curious', 1)
  expect(h.step(.7, 11)).toBe(2)
  expect(h.step(.01, 14)).toBe(0)
  const prior = h.step(.01, 0)
  h.cue('listen', -1)
  expect(h.step(0, 0)).toBe(prior)
  expect(h.step(.6, 0)).toBe(-7)
  h.release()
  expect(h.step(.016, 0)).toBeLessThan(-5)
  expect(h.step(1, 0)).toBe(0)
})
