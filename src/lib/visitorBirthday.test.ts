import { describe, expect, it } from 'vitest'
import { birthdayInYear, nextBirthday } from './visitorBirthday'

describe('local calendar birthday', () => {
  it('uses the birthday month and day without displaying the birth year', () => {
    for (const value of ['1995-05-01', '5/1', '5月1日', '05-01', '5 月 1 日', '05 01', '生日5月1日', '我的生日是 2003 年 5 月 1 日']) {
      expect(birthdayInYear(value, 2026)).toEqual({
        date: '2026-05-01', id: 'local:visitor-birthday', name: '你的生日', type: 'personal',
      })
    }
  })
  it('skips invalid dates and keeps leap birthdays on February 29', () => {
    expect(nextBirthday('2/14', '2026-01-01', ' 小明 ')?.name).toBe('小明的生日')
    expect(nextBirthday(null, '2026-01-01')).toBeNull()
    expect(nextBirthday('02-30', '2026-01-01')).toBeNull()
    expect(nextBirthday('2月29日', '2026-01-01')?.date).toBe('2028-02-29')
    expect(nextBirthday('1-1', '2026-12-31')?.date).toBe('2027-01-01')
    expect(nextBirthday('12-31', '2026-12-31')?.date).toBe('2026-12-31')
  })
})
