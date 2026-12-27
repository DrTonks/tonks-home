import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordHomeVisit } from '@/lib/homeVisit'
import { checkOccasion, markOffered } from './occasions'

const base = new Date(2026, 8, 2, 13)
const day = 86_400_000
const songs = ['alpha.mp3', 'bravo.mp3']
const check = (now = base, playlist = songs, birthday = false) =>
  checkOccasion({ now, songs: playlist, birthday })

let record: string | null
beforeEach(() => {
  record = null
  vi.stubGlobal('localStorage', {
    getItem: () => record,
    setItem: (_key: string, value: string) => { record = value },
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('waits for a nonempty baseline and ignores reordering, removal and reloading', () => {
  expect(check(base, [])).toBeNull()
  expect(check()).toBeNull()
  expect(check(base, [...songs].reverse())).toBeNull()
  expect(check(base, ['alpha.mp3'])).toBeNull()
  expect(check(base, [])).toBeNull()
  expect(check()).toBeNull()
  expect(check(base, ['new.mp3', 'alpha.mp3'])).toBe('new_song')
  expect(check(base, ['new.mp3', 'alpha.mp3'])).toBe('new_song')
  markOffered('new_song', base)
  expect(check(base, ['later.mp3'])).toBeNull()
  expect(check(new Date(+base + day), ['later.mp3'])).toBeNull()
})

it('offers a return only after 14 full days, taking priority over a song added in the meantime', () => {
  expect(check()).toBeNull()
  const almost = new Date(+base + 14 * day - 1)
  expect(check(almost)).toBeNull()
  const later = new Date(+almost + 14 * day)
  expect(check(later, [])).toBe('return')
  expect(check(later, ['third.mp3'])).toBe('return')
  markOffered('return', later)
  expect(check(later, ['third.mp3'])).toBeNull()
  expect(check(new Date(+later + day), ['third.mp3'])).toBeNull()
})

it('gives birthdays priority and only consumes an incoming invitation after display', () => {
  const eve = new Date(2026, 11, 24, 23, 59)
  const christmas = new Date(2026, 11, 25, 0, 1)
  markOffered('outgoing', eve)
  expect(check(eve, [], true)).toBe('birthday')
  markOffered('birthday', eve)
  expect(check(eve, [], true)).toBeNull()
  expect(record).not.toContain('birthday')
  expect(check(christmas, [], true)).toBe('birthday')
  expect(check(christmas, [], false)).toBe('christmas')
  markOffered('christmas', christmas)
  expect(check(christmas, [], true)).toBeNull()
})

it.each([
  [2026, 1, 1, 'new_year'], [2026, 9, 11, 'anniversary'], [2025, 9, 11, null],
  [2026, 2, 17, 'spring'], [2027, 2, 6, 'spring'], [2027, 2, 7, null],
  [2030, 2, 2, null], [2030, 2, 3, 'spring'], [2026, 12, 25, 'christmas'],
] as const)('checks the local date %i-%i-%i', (year, month, date, event) => {
  expect(check(new Date(year, month - 1, date, 0, 1))).toBe(event)
})

it('does not treat a Gregorian fallback or missing Chinese calendar as lunar New Year', () => {
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => { throw new RangeError() })
  expect(check(new Date(2026, 1, 17))).toBeNull()
  expect(check(new Date(2026, 0, 1))).toBe('new_year')
})

it('rebuilds corrupt state and stays quiet when storage is blocked', () => {
  record = '{'
  expect(check()).toBeNull()
  vi.stubGlobal('localStorage', { getItem: () => { throw new Error() } })
  expect(check(base, [], true)).toBeNull()
  expect(() => markOffered('birthday', base)).not.toThrow()
})

it('baselines old versions, ignores promotions and detects new takes', () => {
  record = JSON.stringify({ songs })
  const scan = (songs: string[], versions: string[]) =>
    checkOccasion({ now: base, songs, versions, birthday: false })
  expect(scan(songs, ['b.mp3'])).toBeNull()
  expect(scan(['b.mp3', songs[1]!], [])).toBeNull()
  expect(scan(['b.mp3', songs[1]!], ['new-b.mp3'])).toBe('new_song')
})

it('counts foreground home visits without requiring a desktop pet or admin session', () => {
  vi.useFakeTimers()
  const tab = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', tab)
  vi.setSystemTime(base)
  expect(check()).toBeNull()
  const stop = recordHomeVisit()
  vi.setSystemTime(+base + day * 10)
  tab.hidden = true
  tab.dispatchEvent(new Event('visibilitychange'))
  expect(check(new Date(+base + day * 15))).toBeNull()
  vi.setSystemTime(+base + day * 30)
  tab.hidden = false
  tab.dispatchEvent(new Event('visibilitychange'))
  expect(check(new Date(+base + day * 30))).toBe('return')
  stop()
  const last = record
  tab.hidden = true
  vi.setSystemTime(+base + day * 31)
  tab.dispatchEvent(new Event('visibilitychange'))
  expect(record).toBe(last)
})
