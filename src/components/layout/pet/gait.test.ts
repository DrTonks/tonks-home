import { describe, expect, it } from 'vitest'
import { duration, gait, LEAD_MS, settle, STEP, STEP_MS } from './gait'

describe('right walk contacts', () => {
  it('keeps each planted shoe at its contact point through the whole step', () => {
    let worstSlip = 0
    let smallestAdvance = Infinity
    for (let steps = 1; steps <= 7; steps++) {
      let previous = 0
      for (let i = 0; i <= steps; i++) {
        for (let ms = 0; ms <= STEP_MS; ms++) {
          const pose = gait(LEAD_MS + i * STEP_MS + ms, steps)
          const foot = i % 2 === 0 ? pose.far : pose.near
          worstSlip = Math.max(worstSlip, Math.abs(pose.distance + foot.x - i * STEP), Math.abs(foot.lift), Math.abs(foot.pitch))
          smallestAdvance = Math.min(smallestAdvance, pose.distance - previous)
          previous = pose.distance
        }
      }
      expect(previous).toBeCloseTo(steps * STEP)
    }
    expect(worstSlip).toBeLessThan(1e-10)
    expect(smallestAdvance).toBeGreaterThanOrEqual(0)
  })

  it('starts and finishes in the same side stance and settles without a sideways jump', () => {
    const initial = gait(0, 7)
    const end = gait(duration(7), 7)
    expect(end.distance).toBeCloseTo(STEP * 7)
    expect(end.rise).toBeCloseTo(initial.rise)
    expect(end.sway).toBeCloseTo(initial.sway)
    for (const foot of ['near', 'far'] as const) {
      for (const axis of ['x', 'lift', 'pitch'] as const) {
        expect(end[foot][axis]).toBeCloseTo(initial[foot][axis], 10)
      }
    }
    for (let t = 0; t < duration(7); t += 50) {
      const pose = gait(t, 7)
      const rest = settle(pose, 115)
      expect(rest.distance).toBe(pose.distance)
      for (const foot of [rest.near, rest.far]) {
        expect(Math.abs(foot.x) + Math.abs(foot.lift) + Math.abs(foot.pitch)).toBe(0)
      }
    }
  })
})
