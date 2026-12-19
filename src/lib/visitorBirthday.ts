import type { CalendarEvent } from '@/api/calendar'

export const VISITOR_BIRTHDAY = 'local:visitor-birthday'

// Use the visitor's local calendar. Never store a birth year or send an event.
export function birthdayInYear(value: string | null, year: number, name?: string | null): CalendarEvent | null {
  if (typeof value !== 'string') return null
  const cleaned = value.normalize('NFKC').trim().replace(/^(?:我的?)?生日\s*[是为:]?\s*/, '')
    .replace(/\s*([-/.年月日号])\s*/g, '$1').replace(/\s+/g, '-')
  const match = cleaned.match(/^(?:\d{4}[-/.年])?(\d{1,2})[-/.月](\d{1,2})[日号]?$/)
  if (!match) return null
  const month = Number(match[1]), day = Number(match[2])
  const date = new Date(year, month - 1, day)
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return {
    id: VISITOR_BIRTHDAY, type: 'personal', name: `${name?.trim() || '你'}的生日`,
    date: [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-'),
  }
}

export function nextBirthday(value: string | null, today: string, name?: string | null) {
  const year = Number(today.slice(0, 4))
  for (let offset = 0; offset <= 8; offset++) {
    const event = birthdayInYear(value, year + offset, name)
    if (event && event.date >= today) return event
  }
  return null
}
