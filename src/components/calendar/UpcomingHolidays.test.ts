import { afterEach, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { useVisitorCalendar } from '@/stores/visitorCalendar'
import { nextBirthday } from '@/lib/visitorBirthday'
import UpcomingHolidays from './UpcomingHolidays.vue'

vi.mock('@/api/calendar', () => ({
  getCalendarEvents: async () => ({ success: true, events: [] }),
  getHolidays: async () => ({ success: true, publicHolidays: [] }),
}))

afterEach(() => { vi.useRealTimers() })

async function upcoming(birthday: string | null) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 24, 12))
  const pinia = createPinia()
  const visitor = useVisitorCalendar(pinia)
  vi.spyOn(visitor, 'birthdayAfter').mockImplementation(today => nextBirthday(birthday, today))
  visitor.events = [
    { id: '3', name: '三', date: '2027-01-08', type: 'personal' },
    { id: '0', name: '过期', date: '2026-12-23', type: 'work' },
    { id: '2', name: '二', date: '2027-01-04', type: 'work' },
    { id: '1', name: '一', date: '2026-12-25', type: 'holiday' },
  ]
  const html = await renderToString(createSSRApp(UpcomingHolidays).use(pinia))
  return Array.from(html.matchAll(/title="([^"]+)"/g), match => match[1])
}

it('does not reserve a slot for a distant birthday across New Year', async () => {
  expect(await upcoming('12-21')).toEqual(['一', '二', '三'])
})

it('includes a nearby birthday in chronological order and prioritizes it only on a tie', async () => {
  expect(await upcoming('01-04')).toEqual(['一', '你的生日', '二'])
  expect(await upcoming('12-24')).toEqual(['你的生日', '一', '二'])
  expect(await upcoming(null)).toEqual(['一', '二', '三'])
})
