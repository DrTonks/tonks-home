import { describe, expect, it } from 'vitest'
import { findPerch, perchPosition } from './perch'
import { besidePanel, fitCanvas } from './usePetPlacement'
import { H, W } from './state'

describe('floating beside dialogs', () => {
  it('only shifts overlapping pets and uses the nearest available side', () => {
    const parked = (x: number, y: number) => besidePanel({ x, y }, W, H, 1500, 900, 600, 420)
    expect(parked(10, 300)).toEqual({ x: 10, y: 300 })
    expect(parked(500, 0)).toEqual({ x: 500, y: 0 })
    expect(parked(500, 300)).toEqual({ x: 308, y: 300 })
    expect(parked(780, 300)).toEqual({ x: 1062, y: 300 })
  })
  it('keeps the live canvas hit area in the gutter or releases clicks on very narrow screens', () => {
    for (const [screen, panel] of [[1230, 950], [820, 480]] as const) {
      const fit = fitCanvas(screen, panel, 280)
      expect(fit.interactive).toBe(true)
      expect(fit.scale * 280).toBeLessThan((screen - panel) / 2)
    }
    expect(fitCanvas(820, 770, 280).interactive).toBe(false)
    expect(fitCanvas(1500, 600, 280).scale).toBe(1)
    const pet = { x: 600, y: 610 }
    expect(besidePanel(pet, 280, 280, 1230, 900, 950, 300, 45)).not.toEqual(pet)
  })
  it('leaves the close button clear when the Live2D canvas is wider than the gutter', () => {
    expect(besidePanel({ x: 1130, y: 80 }, 280, 280, 1500, 900, 950, 530))
      .toEqual({ x: 1220, y: 302 })
  })
})

describe('card perch', () => {
  const card = {top: 350, left: 60, right: 310}
  const feet = card.top - H
  it('accepts drops above the edge, past the waist and near either corner', () => {
    expect(findPerch([card], 80, feet - 52)).toBe(card)
    expect(findPerch([card], 80, feet + 130)).toBe(card)
    expect(findPerch([card], 80, feet + 135)).toBeUndefined()
    expect(findPerch([card], 80, feet - 53)).toBeUndefined()
    expect(findPerch([card], card.right + 20 - W / 2, feet)).toBe(card)
    expect(findPerch([card], card.right + 21 - W / 2, feet)).toBeUndefined()
    expect(perchPosition(card, 0, 800).x + W / 2).toBe(card.left + 22)
  })
  it('fits a seated pet on upper cards and leaves the standing position on screen', () => {
    for (const top of [116, 147, 194, 350]) {
      const edge = { ...card, top }
      const seat = perchPosition(edge, 80, 800)
      expect(findPerch([edge], 80, seat.y)).toBe(edge)
      expect(seat.y).toBeGreaterThanOrEqual(0)
      expect(seat.y + seat.shift + H * .75).toBeCloseTo(top)
      expect(top - H * .75 * seat.scale).toBeGreaterThanOrEqual(5.99)
      expect(seat.scale).toBeGreaterThanOrEqual(.75)
    }
    expect(findPerch([{ ...card, top: 75 }], 80, 0)).toBeUndefined()
  })
  it('prefers the nearest lap position and the card directly under the center', () => {
    const next = { ...card, left: 320, right: 460 }
    expect(findPerch([card, next], 326 - W / 2, feet)).toBe(next)
    expect(findPerch([card, { ...card, top: 460 }], 80, feet + 114)?.top).toBe(460)
    expect(findPerch([{ ...card, top: 291 }, card], 80, feet + 20)).toBe(card)
    expect(findPerch([card], 290, feet)).toBeUndefined()
  })
})
