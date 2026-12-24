import { afterEach, expect, it, vi } from 'vitest'
import { readBalances } from './ai-balances'

const { post, createHttpClient } = vi.hoisted(() => {
  const post = vi.fn()
  return { post, createHttpClient: vi.fn(() => ({ post })) }
})
vi.mock('./httpClient', () => ({ createHttpClient }))
afterEach(() => { post.mockReset() })

it('only requests the admin endpoint on demand, with a cancellable uncached read', async () => {
  const { signal } = new AbortController()
  await expect(readBalances('', signal)).rejects.toThrow()
  expect(post).not.toHaveBeenCalled()
  post.mockResolvedValue({ data: '<html>fallback</html>' })
  await expect(readBalances('fake-secret', signal)).rejects.toThrow('Invalid balance report')
  expect(createHttpClient).toHaveBeenCalledWith(expect.objectContaining({ baseURL: '/api/nichika' }))
  expect(post).toHaveBeenCalledWith('/balances', {}, {
    signal, headers: { 'X-Admin-Secret': 'fake-secret' },
    fetchOptions: { cache: 'no-store', redirect: 'error' },
  })
})

it('retains exact amounts, provider failures and unknown currency codes without fabricating a zero', async () => {
  const amount = { currency: 'XYZ', total: '0.000000000001', granted: '0', topped_up: '0.000000000001' }
  const data = {
    checked_at: '2026-12-24T00:32:00Z',
    providers: [
      { id: 'deepseek', name: 'DeepSeek', status: 'rate_limited' },
      { id: 'fish', name: 'Fish Audio', status: 'ok', balances: [amount, {}, null] },
      { id: 'deepseek_search', name: 'Search', status: 'not_configured', balances: [] },
    ],
  }
  post.mockResolvedValue({ data })
  const result = await readBalances('test', new AbortController().signal)
  expect(result.providers.map(p => p.status)).toEqual(['rate_limited', 'ok', 'not_configured'])
  expect(result.providers.map(p => p.balances)).toEqual([[], [amount], []])
})
