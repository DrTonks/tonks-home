import { expect, it } from 'vitest'
import { guestHeight, nichikaLayout } from './nichikaSize'

it('anchors the cropped portrait to the bottom and preserves a horizontal drag across resizes', () => {
  for (const [width, height] of [[1440, 900], [769, 870], [810, 370], [1920, 1080]] as const) {
    for (const at of [0, .18, .5, .8, 1]) {
      const rest = nichikaLayout(width, height, at, 0)
      expect(rest.y + rest.h).toBe(height)
      expect(rest.x).toBeCloseTo((width - rest.w) * at)
      const panel = Math.min(width - 30, 960)
      const moved = nichikaLayout(width, height, at, panel)
      expect(moved.y + moved.h).toBe(height)
      const room = (width - panel) / 2
      if (room >= moved.w) expect(moved.x + moved.w <= room || moved.x >= width - room).toBe(true)
      else expect(moved.x === 0 || moved.x === width - moved.w).toBe(true)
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
    const rest = nichikaLayout(1440, 900, x, 0, true)
    expect(rest.x).toBeCloseTo(x * (1440 - rest.w))
    const parked = nichikaLayout(1440, 900, x, 950, true)
    expect(parked.x + parked.w <= 245 || parked.x >= 1195).toBe(true)
    const narrow = nichikaLayout(900, 600, x, 870, true)
    expect(narrow.x).toBeGreaterThanOrEqual(0)
    expect(narrow.x + narrow.w).toBeLessThanOrEqual(900)
  }
})

it.each([false, true])('lets the singer cross dialogs without a jump, guest=%s', guest => {
  for (const [width, panel] of [[920, 865], [1366, 950], [1440, 480], [1440, 384], [1920, 950]] as const) {
    const room = (width - panel) / 2
    for (const at of [0, .2, .49, .5, .51, .8, 1]) {
      const held = nichikaLayout(width, 900, at, panel, guest, true)
      const released = nichikaLayout(width, 900, at, panel, guest, false)
      expect(held.x).toBeCloseTo(at * (width - held.w))
      expect(held.w).toBe(released.w)
      expect(held.h).toBe(released.h)
      expect(released.y + released.h).toBe(900)
      const edge = at < .5 ? released.x : width - released.x - released.w
      expect(edge).toBeGreaterThanOrEqual(0)
      expect(edge).toBeLessThanOrEqual(Math.max(0, room - held.w))
    }
  }
})
