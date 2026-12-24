import { expect, it } from 'vitest'
import { createFrameClock } from './frameRate'

it.each([60, 90, 120, 144])('targets 60 fps at %i Hz without changing motion speed', hz => {
  const tick = createFrameClock()
  const draws = Array.from({ length: hz * 3 + 1 }, (_, i) => tick(i * 1000 / hz))
    .filter((dt): dt is number => dt !== undefined)
  expect(draws.length).toBe(181)
  expect(draws.reduce((n, dt) => n + dt, 0)).toBeCloseTo(3)
})

it('backs off under sustained pressure and recovers with headroom', () => {
  const tick = createFrameClock()
  let t = 100
  function run(hz: number, seconds: number) {
    let count = 0
    for (let i = 0; i < hz * seconds; i++, t += 1000 / hz) if (tick(t) !== undefined) count++
    return count
  }
  run(40, 2)
  expect(run(40, 1)).toBeLessThanOrEqual(31)
  run(60, 5)
  expect(run(60, 1)).toBeGreaterThanOrEqual(59)
  expect(tick(t + 10000)).toBe(.1)
})
