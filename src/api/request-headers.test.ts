import { afterEach, expect, it, vi } from 'vitest'
import { api, verifyAdminSecret } from './index'

const adapter = api.defaults.adapter
afterEach(() => {
  api.defaults.adapter = adapter
  vi.unstubAllGlobals()
})

it('never places the admin token in a URL or a public read, and honors explicit login', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'stored' })
  const calls: unknown[] = []
  api.defaults.adapter = async config => {
    calls.push([config.url, config.headers.get('X-Admin-Secret')])
    return { config, status: 200, statusText: 'OK', data: { success: true }, headers: {} }
  }
  await api.get('/music/list')
  await api.get('/github/stats')
  await api.get('/pet/recommendations')
  await api.post('/calendar/events', {})
  await verifyAdminSecret('new-login')
  await api.post('https://example.invalid/external', {})
  expect(calls).toEqual([
    ['/music/list', undefined], ['/github/stats', undefined],
    ['/pet/recommendations', 'stored'], ['/calendar/events', 'stored'],
    ['/calendar/events', 'new-login'], ['https://example.invalid/external', undefined],
  ])
})

it('omits same-origin cookies while preserving explicit headers', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'stored' })
  let sent: Request | undefined
  await api.get('https://example.invalid/diary', {
    headers: { 'X-Community-Identity': 'visitor' },
    env: { fetch: async (input, init) => {
      sent = new Request(input, init)
      return Response.json({ success: true })
    } },
  })
  expect(sent?.credentials).toBe('omit')
  expect(sent?.headers.get('X-Community-Identity')).toBe('visitor')
  expect(api.defaults.withXSRFToken).toBe(false)
})

it.each(['ECONNABORTED', 'ETIMEDOUT'])('reports %s as a timeout and propagates the error', async code => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const timeout = Object.assign(new Error('timeout'), { code })
  api.defaults.adapter = async () => { throw timeout }
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await expect(api.get('/query')).rejects.toBe(timeout)
    expect(log).toHaveBeenCalledWith('[API] 请求超时')
  } finally {
    log.mockRestore()
  }
})
