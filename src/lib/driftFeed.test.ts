import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchFeed = vi.fn(async () => ({
  ok: true,
  json: async () => ({ items: [{ page: 'about' }] }),
}))
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), setTimeout })
  vi.stubGlobal('document', { hidden: false })
  vi.stubGlobal('location', { search: '' })
  vi.stubGlobal('localStorage', { getItem: () => '1' })
  vi.stubGlobal('fetch', fetchFeed)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('opening drift feed', () => {
  it('reuses the anonymous opening request only once', async () => {
    const { preloadDrift, readDrift } = await import('./driftFeed')
    preloadDrift()
    const signal = new AbortController().signal
    expect(await readDrift(signal)).toEqual([{ page: 'about' }])
    expect(fetchFeed).toHaveBeenCalledTimes(1)
    expect(fetchFeed).toHaveBeenCalledWith(
      '/api/blog/community/drift',
      expect.objectContaining({ credentials: 'omit' }),
    )
    await readDrift(signal)
    expect(fetchFeed).toHaveBeenCalledTimes(2)
  })
  it('avoids preloading for the community link, hidden tab, reduced motion or first visit', async () => {
    const { preloadDrift } = await import('./driftFeed')
    vi.stubGlobal('location', { search: '?open=community' })
    preloadDrift()
    vi.stubGlobal('location', { search: '' })
    vi.stubGlobal('document', { hidden: true })
    preloadDrift()
    vi.stubGlobal('document', { hidden: false })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }), setTimeout })
    preloadDrift()
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), setTimeout })
    vi.stubGlobal('localStorage', { getItem: () => null })
    preloadDrift()
    vi.stubGlobal('localStorage', undefined)
    preloadDrift()
    expect(fetchFeed).not.toHaveBeenCalled()
  })
  it('discards an opening response after five minutes', async () => {
    const { preloadDrift, readDrift } = await import('./driftFeed')
    preloadDrift()
    await vi.advanceTimersByTimeAsync(300001)
    await readDrift(new AbortController().signal)
    expect(fetchFeed).toHaveBeenCalledTimes(2)
  })
})
