import { expect, it } from 'vitest'
import { bridgeMotion, createBodyMotion, spokenMotion, sungMotion } from './bodyMotion'

function rig() {
  const hip = { x: -2, rotation: 0 }
  const waist = { x: -4, rotation: 88, parent: hip }
  const chest = { x: 646, rotation: -1, parent: waist }
  const neck = { x: 815, rotation: 5, parent: chest }
  const bones = new Map(Object.entries({ hip, body1: waist, body2: chest, neck }))
  const motion = createBodyMotion({ findBone: name => bones.get(name) ?? null })!
  return { hip, waist, chest, neck, motion }
}

it('keeps head, waist and chest local transforms intact after every world update', () => {
  for (const hz of [30, 60, 120]) {
    const { hip, waist, chest, neck, motion } = rig()
    const initial = [hip.x, waist.rotation, chest.x, neck.rotation]
    for (let i = 0; i < hz; i++) {
      motion.apply(out => spokenMotion(out, 'back_short', 1.15), 1 / hz, 420, true)
      if (i === hz - 1) {
        expect(hip.x).toBeCloseTo(.28, 2)
        expect(chest.x).toBeCloseTo(653.36, 2)
      }
      motion.restore()
      expect([hip.x, waist.rotation, chest.x, neck.rotation]).toEqual(initial)
    }
    motion.reset()
    motion.apply(() => { throw Error('zero time step') }, 0, 420, true)
    expect(hip.x).toBe(-2)
    motion.restore()
  }
})

it('ignores incompatible skeletons, arm relays and unscored dialogue', () => {
  expect(createBodyMotion({ findBone: () => null })).toBeUndefined()
  expect(createBodyMotion({ findBone: () => ({ x: 1, rotation: 2 }) })).toBeUndefined()
  const { hip, motion } = rig()
  motion.apply(() => { throw Error('mid relay') }, .1, 420, false)
  expect(hip.x).toBe(-2)
  motion.restore()
  motion.apply(out => spokenMotion(out, 'unknown', 1.1), .1, 420, true)
  expect(hip.x).toBe(-2)
  motion.restore()
})

it('keeps the three bridge answers distinct and releases at the next lyric', () => {
  const out = { side: 0, lift: 0 }
  for (const [time, expected] of [[146, 0], [147.3, .91], [150.5, -.96], [153.4, .57], [154.57, 0]] as const) {
    bridgeMotion(out, time)
    expect(out.side).toBeCloseTo(expected)
  }
  sungMotion(out, 12, 11, 13, true)
  expect(out.side).toBe(0)
  sungMotion(out, 13, 11, 15, true)
  expect(out.side).toBeCloseTo(.78)
  sungMotion(out, 15, 11, 15, true)
  expect(out).toEqual({ side: 0, lift: 0 })
})
