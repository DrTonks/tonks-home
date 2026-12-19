import { describe, it, expect } from 'vitest'
import { recommendationLine } from './driftRecommendation'
const row = {
  id: 1,
  category: 'book' as const,
  user_name: 'unknown',
  city: 'test',
  content: '小王子',
  created_at: '2026-12-18T16:30:00+00:00',
}
const now = Date.parse(row.created_at)
const fresh = recommendationLine(row, now)!
const week = recommendationLine(row, now + 7 * 86400000)!
describe('recommendation drift', () => {
  it('uses the Shanghai date and only the public fields needed on screen', () => {
    expect(fresh).toMatchObject({ name: '匿名访客', label: '12月19日', line: '小王子' })
    expect(fresh).not.toHaveProperty('city')
    expect(recommendationLine(row, now - 1000)).toBeUndefined()
    expect(recommendationLine({ ...row, created_at: '?' }, now)).toBeUndefined()
  })
  it('halves weight each week', () => {
    expect(week.weight).toBe(0.5)
  })
})
