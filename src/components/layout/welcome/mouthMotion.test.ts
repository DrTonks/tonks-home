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

it.each([30, 60, 120])('eases into round and spread vowels at %i Hz without flickering on a single frame', hz => {
  const m = createMouthMotion()
  expect(m.lips('round', 1 / hz, .8).form).toBe('normal')
  for (let i = 0; i < hz / 5; i++) m.lips('round', 1 / hz, .8)
  expect(m.lips('round', 1 / hz, .8).form).toBe('round')
  for (let i = 0; i < hz / 5; i++) m.lips('wide', 1 / hz, .8)
  expect(m.lips('wide', 1 / hz, .8).form).toBe('normal')
  m.reset()
  expect(m.lips('neutral', 1 / hz, .8)).toMatchObject({ form: 'normal', height: .8 })
})

it.each([30, 60, 120])('keeps the mouth open while a held vowel narrows at %i Hz', hz => {
  const m = createMouthMotion()
  const dt = 1 / hz
  const hold = m.lips('soft', 1, .8)
  let last = hold
  for (let i = 0; i < hz * 2; i++) {
    const next = m.lips('wide', dt, .8)
    expect(next.form).toBe('normal')
    expect(next.width).toBeGreaterThanOrEqual(last.width)
    expect(next.height).toBeLessThanOrEqual(last.height)
    expect(last.height - next.height).toBeLessThan(.06)
    last = next
  }
  expect(last.width).toBeGreaterThan(hold.width)
  expect(last.height).toBeCloseTo(.48)
  expect(m.lips('closed', dt, .8)).toMatchObject({ form: 'closed', height: 0 })
})

it.each([30, 60, 120])('shows a short rounded glide without flashing or sticking at %i Hz', hz => {
  const m = createMouthMotion()
  const dt = 1 / hz
  for (const seconds of [.06, .08, .102]) {
    m.reset()
    let shown = 0
    for (let i = 0; i < Math.round(seconds * hz); i++) {
      if (m.lips('round', dt, .9).form === 'round') shown++
    }
    for (let i = 0; i < Math.round(.2 * hz); i++) {
      if (m.lips('soft', dt, .9).form === 'round') shown++
    }
    expect(shown).toBeGreaterThanOrEqual(2)
    expect(m.lips('soft', dt, .9).form).toBe('normal')
  }
  expect(m.lips('round', .3, .8).form).toBe('round')
  expect(m.lips('oval', .3, .8).form).toBe('normal')
  expect(m.lips('round', .3, .8).form).toBe('round')
  expect(m.lips('closed', dt, .8).form).toBe('closed')
})
