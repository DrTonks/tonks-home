import { expect, it } from 'vitest'
import { guestHeight, guestLayout, nichikaLayout, recordLayout } from './nichikaSize'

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

it('matches the resident portrait on a clear desktop and only shrinks to fit captions or a panel', () => {
  for (const [w, h] of [[2040, 1020], [1440, 900], [1366, 768], [960, 720]] as const) {
    const normal = nichikaLayout(w, h, 0, 0).h
    expect(guestHeight(w, h, 0)).toBe(normal)
    expect(guestHeight(w, h, w - 270)).toBeLessThan(normal)
    expect(guestHeight(w, h, w - 270) * .385).toBeLessThanOrEqual(135)
  }
  expect(guestHeight(1280, 600, 0)).toBe(440)
  expect(guestHeight(810, 370, 0)).toBe(210)
})

it('keeps dragged guests beside panels without stealing their controls', () => {
  for (const x of [0, .3, .51, .94, 1]) {
    const rest = guestLayout(1440, 900, x, 0)
    expect(rest.interactive).toBe(true)
    expect(rest.x).toBeCloseTo(x * (1440 - rest.w))
    const parked = guestLayout(1440, 900, x, 950)
    expect(parked.interactive).toBe(false)
    expect(parked.x + parked.w <= 245 || parked.x >= 1195).toBe(true)
    const narrow = guestLayout(900, 600, x, 870)
    expect(narrow.x).toBeGreaterThanOrEqual(0)
    expect(narrow.x + narrow.w).toBeLessThanOrEqual(900)
  }
})

it.each([false, true])('lets the singer cross the library without a jump, guest=%s', guest => {
  for (const width of [920, 1366, 1440, 1920]) {
    const panel = Math.min(950, width * .94)
    const room = (width - panel) / 2
    for (const at of [0, .2, .49, .5, .51, .8, 1]) {
      const held = recordLayout(width, 900, at, panel, guest, true)
      const released = recordLayout(width, 900, at, panel, guest, false)
      expect(held.x).toBeCloseTo(at * (width - held.w))
      expect(held.w).toBe(released.w)
      expect(held.h).toBe(released.h)
      expect(released.interactive).toBe(true)
      expect(released.y + released.h).toBe(900)
      const edge = at < .5 ? released.x : width - released.x - released.w
      expect(edge).toBeGreaterThanOrEqual(0)
      expect(edge).toBeLessThanOrEqual(Math.max(0, room - held.w))
    }
  }
})
