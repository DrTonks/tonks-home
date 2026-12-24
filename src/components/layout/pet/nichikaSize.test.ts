import { expect, it } from 'vitest'
import { nichikaLayout } from './nichikaSize'

it('anchors the cropped portrait to the bottom and preserves a horizontal drag across resizes', () => {
  for (const [width, height] of [[1440, 900], [769, 870], [810, 370], [1920, 1080]] as const) {
    for (const at of [0, .18, .5, .8, 1]) {
      const rest = nichikaLayout(width, height, at, 0)
      expect(rest.y + rest.h).toBe(height)
      expect(rest.x).toBeCloseTo((width - rest.w) * at)
      expect(rest.scale).toBe(1)
      const panel = Math.min(width - 30, 960)
      const moved = nichikaLayout(width, height, at, panel)
      expect(moved.origin).toBe(at >= .5 ? 'right' : 'left')
      expect(moved.y + moved.h).toBe(height)
      if (moved.interactive) {
        const visible = moved.w * moved.scale
        const x = moved.x + (at >= .5 ? moved.w - visible : 0)
        expect(x + visible <= (width - panel) / 2 || x >= (width + panel) / 2).toBe(true)
      }
      expect(nichikaLayout(width, height, at, 0)).toEqual(rest)
    }
  }
})

it('keeps the status card accessible on a tall compact desktop and leaves more headroom on a wide desktop', () => {
  const tall = nichikaLayout(769, 1080, 1, 0)
  expect(tall.y).toBeGreaterThan(1080 * .42 - 95)
  expect(nichikaLayout(1440, 900, 1, 0).h).toBe(693)
})
