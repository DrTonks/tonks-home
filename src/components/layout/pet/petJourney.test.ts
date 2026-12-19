import { describe, expect, it } from 'vitest'
import { H } from './state'
import { planJourney, sampleJourney, strollHeight } from './petJourney'

describe('nearby strolls', () => {
  const from = { x: 130, y: 300 }
  it('sometimes walks straight, sometimes hops a short distance without a mouse', () => {
    expect(strollHeight(from, 1, null, 900, () => .6)).toBe(300)
    expect(strollHeight(from, 1, null, 900, () => 0)).toBe(246)
    expect(strollHeight({ ...from, y: 0 }, -1, null, 900, () => 0)).toBe(54)
  })
  it('keeps pointer-biased strolls local and respects the height band', () => {
    const y = (mouseY: number) => strollHeight(from, 1, { x: 800, y: mouseY }, 900, () => .1)
    expect(y(300)).toBe(300)
    expect(y(300 + H)).toBe(300)
    expect(y(0)).toBe(196)
    expect(y(899)).toBe(404)
  })
})

describe('jump route', () => {
  const plan = (y: number) => planJourney({ x: 30, y: 420 }, { x: 1480, y }, 33, 1600, 900)
  it.each([420, 420 + H / 2, 420 + H])('walks throughout the inclusive height band at %i', y => {
    expect(plan(y).segments.map(s => s.type)).toEqual(['walk'])
  })
  it('only adds a level hop on the seat leg with headroom', () => {
    const path = (mode: 'panel' | 'perch', y: number) => planJourney(
      { x: 30, y }, { x: 420, y: y + H / 2 }, 33, 1600, 900, mode)
    expect(path('panel', 45).segments.map(s => s.type)).toEqual(['walk'])
    expect(path('perch', 45).segments.map(s => s.type)).toEqual(['jump', 'walk'])
    expect(path('perch', 0).segments.map(s => s.type)).toEqual(['walk'])
  })
  it('limits each upward hop, drops in one hop and walks the remaining distance', () => {
    const up = plan(0)
    expect(up.segments.filter(s => s.type === 'jump')).toHaveLength(5)
    expect(plan(875).segments.map(s => s.type)).toEqual(['jump', 'walk'])
    for (const route of [up, plan(875)]) {
      for (const s of route.segments) if (s.type === 'jump') {
        expect(Math.abs(s.dx)).toBeLessThanOrEqual(76)
        expect(s.dy).toBeGreaterThanOrEqual(-104)
      }
      for (let t = 0; t < route.total; t += 17) {
        const frame = sampleJourney(route, t, 33)
        expect(frame.y).toBeGreaterThanOrEqual(-1e-6)
        expect(frame.y).toBeLessThanOrEqual(900 - H + 1e-6)
      }
    }
  })
})
