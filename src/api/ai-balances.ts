import { createHttpClient } from './httpClient'

export type BalanceStatus = 'ok' | 'not_configured' | 'unavailable' | 'unauthorized' | 'rate_limited'
export interface ModelBalance {
  currency: string
  total: string
  granted?: string
  topped_up?: string
}
export interface ProviderBalance {
  id: 'deepseek' | 'fish' | 'deepseek_search'
  name: string
  status: BalanceStatus
  balances: ModelBalance[]
  available?: boolean
}
export interface BalanceReport {
  providers: ProviderBalance[]
  checked_at: string
}

const client = createHttpClient({ baseURL: '/api/nichika', timeout: 15000 })

export async function readBalances(secret: string, signal: AbortSignal): Promise<BalanceReport> {
  if (!secret) throw new Error('Admin login required')
  const { data } = await client.post<BalanceReport>('/balances', {}, {
    headers: { 'X-Admin-Secret': secret },
    fetchOptions: { cache: 'no-store', redirect: 'error' },
    signal,
  })
  if (!Array.isArray(data?.providers) || !data.providers.length || !Number.isFinite(Date.parse(data.checked_at))) {
    throw new Error('Invalid balance report')
  }
  // Keep provider precision and currency labels. One empty response should
  // never turn into a zero balance or hide other providers' results.
  const providers = data.providers.map(provider => {
    const balances = Array.isArray(provider.balances)
      ? provider.balances.filter(entry => typeof entry?.total === 'string' && entry.total.trim())
      : []
    return { ...provider, balances }
  })
  return { providers, checked_at: data.checked_at }
}
