import { describe, expect, it } from 'vitest'
import { ankleOffset, bootPlacement, SIDE_SCALE, TURN_FIT_X, TURN_FIT_Y, planStroll, duration, gait, LEAD_MS, settle, STEP, STEP_MS } from './gait'

describe('right walk contacts', () => {
  it('returns both boots to the half-turn artwork after a walk or interruption', () => {
    for (let steps = 1; steps <= 7; steps++) {
      const interrupted = settle(gait(LEAD_MS + .45 * STEP_MS, steps), 115)
      for (const pose of [gait(0, steps), gait(duration(steps), steps), interrupted]) {
        for (const near of [true, false]) {
          const foot = near ? pose.near : pose.far
          const boot = bootPlacement(foot, near, 0)
          expect(foot.travel).toBe(0)
          expect(boot.x).toBeCloseTo(near ? 74 : 98)
          expect(boot.y).toBeCloseTo(217)
          expect((boot.y + 7) * TURN_FIT_Y * 195 / 226).toBeCloseTo(224 * 195 / 228)
        }
      }
    }
  })

  it('keeps each planted shoe at its contact point through the whole step', () => {
    let worstSlip = 0
    let smallestAdvance = Infinity
    for (let steps = 1; steps <= 7; steps++) {
      let previous = 0
      for (let i = 0; i <= steps; i++) {
        for (let ms = 0; ms <= STEP_MS; ms++) {
          const pose = gait(LEAD_MS + i * STEP_MS + ms, steps)
          const foot = i % 2 === 0 ? pose.far : pose.near
          const pivot = foot.pitch > 0 ? 8 + 6 * foot.travel : -7
          const ankle = ankleOffset(foot)
          const boot = bootPlacement(foot, i % 2 === 1, 0)
          const planted = bootPlacement({ ...foot, x: 0 }, i % 2 === 1, 0)
          const slip = (boot.x - planted.x) * TURN_FIT_X + (pose.distance - i * STEP) * SIDE_SCALE
          const contactX = ankle.x + pivot * Math.cos(foot.pitch) - 7 * Math.sin(foot.pitch)
          const contactY = ankle.y + pivot * Math.sin(foot.pitch) + 7 * Math.cos(foot.pitch)
          worstSlip = Math.max(worstSlip, Math.abs(slip), Math.abs(pose.distance + foot.x - i * STEP),
            Math.abs(foot.lift), Math.abs(contactX - pivot), Math.abs(contactY - 7))
          smallestAdvance = Math.min(smallestAdvance, pose.distance - previous)
          previous = pose.distance
        }
      }
      expect(previous).toBeCloseTo(steps * STEP)
    }
    expect(worstSlip).toBeLessThan(1e-10)
    expect(smallestAdvance).toBeGreaterThanOrEqual(0)
  })

  it('rolls through contact without snapping or changing the planted boot width', () => {
    for (let steps = 1; steps <= 7; steps++) {
      for (let i = 0; i <= steps; i++) {
        const start = LEAD_MS + i * STEP_MS
        const planted = i % 2 === 0 ? 'far' : 'near'
        const contact = gait(start, steps)[planted]
        for (let dt = 1; dt <= STEP_MS; dt += 10) {
          expect(gait(start + dt, steps)[planted].travel).toBe(contact.travel)
        }
        for (const dt of [-1, 1]) {
          const before = gait(start, steps)
          const after = gait(start + dt, steps)
          expect(Math.abs(before.sway - after.sway)).toBeLessThan(.001)
          expect(Math.abs(before.rise - after.rise)).toBeLessThan(.03)
          for (const key of ['lean', 'hair', 'hem'] as const) {
            expect(Math.abs(before[key] - after[key])).toBeLessThan(.001)
          }
          for (const foot of ['near', 'far'] as const) {
            expect(Math.abs(before[foot].pitch - after[foot].pitch)).toBeLessThan(.001)
            expect(after[foot].lift).toBeLessThan(.001)
            expect(Math.abs(before[foot].travel - after[foot].travel)).toBeLessThan(.001)
          }
        }
      }
    }
  })

  it('anticipates, absorbs a heel strike and lets hair and coat settle', () => {
    const at = (t: number) => gait(LEAD_MS + STEP_MS * t, 5)
    expect(at(0).lean).toBeGreaterThan(0)
    expect(at(1).near.pitch).toBeLessThan(0)
    expect(at(1).far.pitch).toBeGreaterThan(0)
    expect(at(1.15).rise).toBeLessThan(at(1).rise)
    expect(at(1.69).rise).toBeGreaterThan(at(1).rise)
    expect(at(1.8).near.pitch).toBeGreaterThan(0)
    for (const key of ['hair', 'hem', 'shift', 'load', 'lean'] as const) {
      expect(at(6)[key]).toBeCloseTo(0)
      expect(settle(at(2.4), 115)[key]).toBeCloseTo(0)
    }
  })

  it('starts and finishes in the same side stance and settles without a sideways jump', () => {
    const initial = gait(0, 7)
    const end = gait(duration(7), 7)
    expect(end.distance).toBeCloseTo(STEP * 7)
    expect(end.rise).toBeCloseTo(initial.rise)
    expect(end.sway).toBeCloseTo(initial.sway)
    for (const foot of ['near', 'far'] as const) {
      for (const axis of ['x', 'lift', 'pitch', 'travel'] as const) {
        expect(end[foot][axis]).toBeCloseTo(initial[foot][axis], 10)
      }
    }
    for (let t = 0; t < duration(7); t += 50) {
      const pose = gait(t, 7)
      const rest = settle(pose, 115)
      expect(rest.distance).toBe(pose.distance)
      for (const foot of [rest.near, rest.far]) {
        expect(Math.abs(foot.x) + Math.abs(foot.lift) + Math.abs(foot.pitch) + Math.abs(foot.travel)).toBe(0)
      }
    }
  })
})

describe('manual strolls', () => {
  it('allows either direction and both outcomes after looking around', () => {
    expect(planStroll(8, 8, () => .2).direction).toBe(1)
    expect(planStroll(8, 8, () => .9).direction).toBe(-1)
    const draws = [.2, .1, .3, .9, .9, .5]
    expect(planStroll(8, 8, () => draws.shift()!).next?.direction).toBe(1)
  })

  it('stays on screen for the whole route, including a turn at an edge', () => {
    let seed = 27
    const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
    for (let l = 0; l <= 9; l++) for (let r = 0; r <= 9; r++) {
      for (let i = 0; i < 100; i++) {
        const { direction, count, next } = planStroll(l, r, random)
        const x = direction * count
        const y = x + (next ? next.direction * next.count : 0)
        if (x < -l || x > r || y < -l || y > r || count + (next?.count ?? 0) > 7 ||
          (l + r > 0 && !count)) throw new Error(JSON.stringify({ l, r, direction, count, next }))
      }
    }
  })
})
