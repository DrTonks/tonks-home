import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { getQuery, type QueryResponse } from '@/api/device'
import { useDeviceStore } from './device'

vi.mock('@/api/device', () => ({ getQuery: vi.fn() }))

it.each(['success', 'error'])('ignores stale device %s after a layout change', async result => {
  setActivePinia(createPinia())
  const store = useDeviceStore()
  let finish!: () => void
  const status: QueryResponse = { success: true, status: 99, timestamp: 200, info: { status: 99, name: '未知' } }
  vi.mocked(getQuery)
    .mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => result === 'success' ? resolve({ ...status, timestamp: 100 }) : reject(new Error('obsolete'))
    }))
    .mockResolvedValueOnce(status)
  const previous = store.fetchQuery()
  await store.fetchQuery()
  finish()
  await previous
  expect(store.currentStatus).toEqual(status)
  expect(store.error).toBeNull()
  expect(store.loading).toBe(false)
})
