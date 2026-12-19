import { describe, expect, it } from 'vitest'
import { findPerch } from './perch'
import { H } from './state'

describe('card perch', () => {
  const card = {top: 350, left: 60, right: 310}
  const feet = card.top - H
  it('allows the lower half to overlap without snapping from above the waist', () => {
    expect(findPerch([card], 80, feet - 28)).toBe(card)
    expect(findPerch([card], 80, feet + H / 2)).toBe(card)
    expect(findPerch([card], 80, feet + H / 2 + 1)).toBeUndefined()
    expect(findPerch([card], 80, feet - 29)).toBeUndefined()
  })
  it('prefers the nearest eligible edge and respects screen and card bounds', () => {
    expect(findPerch([{ ...card, top: 291 }, card], 80, feet + 20)).toBe(card)
    expect(findPerch([card], 290, feet)).toBeUndefined()
    expect(findPerch([{...card,top:H - 1}], 80, 0)).toBeUndefined()
  })
})
