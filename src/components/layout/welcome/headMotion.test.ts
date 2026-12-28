import { expect, it } from 'vitest'
import { createHeadMotion, type HeadGesture } from './headMotion'

it('keeps every overlay subtle and returns to the authored pose at different frame rates', () => {
  const peaks = { curious: 2, warm: 1.2, listen: 1.5, beat: .65 }
  for (const fps of [24, 60, 120]) {
    for (const gesture of Object.keys(peaks) as HeadGesture[]) {
      const h = createHeadMotion()
      h.cue(gesture, -1)
      const trace = Array.from({ length: fps * 3 }, () => h.step(1 / fps, 0))
      expect(Math.min(...trace)).toBeCloseTo(-peaks[gesture])
      expect(Math.max(...trace)).toBe(0)
      expect(trace.at(-1)).toBe(0)
      expect(Math.max(...trace.slice(1).map((x, i) => Math.abs(x - trace[i]!))) * fps).toBeLessThan(6)
    }
  }
})

it('defers to an authored lean in either direction', () => {
  const h = createHeadMotion()
  h.cue('curious', 1)
  expect(h.step(.75, 0)).toBe(2)
  expect(h.step(0, 2)).toBe(1)
  expect(h.step(0, 4)).toBe(0)
  expect(h.step(0, -8)).toBe(0)
})

it('blends interruptions and releases without snapping', () => {
  const h = createHeadMotion()
  h.cue('curious', 1)
  const prior = h.step(.8, 1)
  h.cue('listen', -1)
  expect(h.step(0, 1)).toBe(prior)
  expect(h.step(.65, 0)).toBe(-1.5)
  h.release()
  expect(h.step(.016, 0)).toBeLessThan(-1.35)
  expect(h.step(1.2, 0)).toBe(0)
})
