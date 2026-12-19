import { afterEach, expect, it, vi } from 'vitest'
import { createPinia, disposePinia } from 'pinia'
import { useVisitorCalendar } from './visitorCalendar'
import { VISITOR_BIRTHDAY } from '@/lib/visitorBirthday'

afterEach(() => vi.unstubAllGlobals())

it('keeps events local across reload, forbids public and birthday changes, and handles quota failure', () => {
  const origin = new Map<string, string>()
  const request = vi.fn()
  const write = vi.fn((key: string, value: string) => origin.set(key, value))
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('localStorage', { getItem: (key: string) => origin.get(key), setItem: write })
  const pinia = createPinia()
  const calendar = useVisitorCalendar(pinia)
  const item = { date: '2026-12-22', name: '散步', type: 'personal' as const }
  expect(calendar.update(null, item)).toBe(true)
  const id = calendar.events[0]!.id
  expect(calendar.update(VISITOR_BIRTHDAY)).toBe(false)
  expect(calendar.update('public-event')).toBe(false)
  expect(calendar.update(id, { ...item, name: '复习' })).toBe(true)
  disposePinia(pinia)
  const second = createPinia()
  const restored = useVisitorCalendar(second)
  expect(restored.events[0]?.name).toBe('复习')
  write.mockImplementationOnce(() => { throw new Error('quota') })
  expect(restored.update(id)).toBe(false)
  expect(restored.events).toHaveLength(1)
  expect(restored.error).toBeTruthy()
  expect(restored.update(id)).toBe(true)
  expect(restored.events).toEqual([])
  expect(request).not.toHaveBeenCalled()
  disposePinia(second)
})
