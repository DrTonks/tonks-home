import { expect, it } from 'vitest'
import { createMouthMotion } from './mouthMotion'

it('uses typing only for unvoiced lines, and bridges short gaps within a phrase', () => {
  const m = createMouthMotion()
  expect(m.speech(undefined, .02, true)).toBe(true)
  expect(m.speech(undefined, .02, false)).toBe(false)
  expect(m.speech(0, .02, true)).toBe(false)
  expect(m.speech(.25, .02, false)).toBe(true)
  expect(m.speech(0, .08, false)).toBe(true)
  expect(m.speech(.1, .02, false)).toBe(true)
  expect(m.speech(0, .08, false)).toBe(true)
  expect(m.speech(0, .05, false)).toBe(false)
  expect(m.speech(.09, .02, false)).toBe(false)
})

it.each([30, 60, 120])('opens on sung vowels, relaxes during a rest and resets on pose change at %i Hz', hz => {
  const m = createMouthMotion()
  function note(value: number, seconds: number) {
    let result = 0
    for (let i = 0; i < Math.round(seconds * hz); i++) result = m.sing(value, 1 / hz)
    return result
  }
  expect(note(.02, .2)).toBe(0)
  expect(note(.25, .2)).toBeCloseTo(.42, 2)
  expect(note(1, .2)).toBeGreaterThan(.98)
  expect(note(0, .07)).toBeGreaterThan(0)
  expect(note(0, .1)).toBe(0)
  note(1, .2)
  m.reset()
  expect(note(0, .04)).toBe(0)
})
