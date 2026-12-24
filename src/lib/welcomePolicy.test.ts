import { afterEach, expect, it, vi } from 'vitest'

vi.mock('./noticeBridge', () => ({ seenOnPeer: vi.fn() }))
async function setup({ mobile = false, preview = false, cookies = '', seen = '' } = {}) {
  vi.resetModules()
  const storage = new Map([['welcome_shown_version', seen]])
  vi.stubGlobal('document', { cookie: cookies })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: mobile }) })
  vi.stubGlobal('location', { search: preview ? '?welcome=1' : '' })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
  const { seenOnPeer } = await import('./noticeBridge')
  return { seenOnPeer: vi.mocked(seenOnPeer).mockReset(), storage, ...await import('./welcomePolicy') }
}

afterEach(() => vi.unstubAllGlobals())

it('deduplicates the cold check and mirrors only the current read version', async () => {
  const env = await setup({ seen: '1.4' })
  env.seenOnPeer.mockResolvedValue(true)
  expect(await Promise.all([env.resolveWelcome(), env.resolveWelcome()])).toEqual([false, false])
  expect(env.seenOnPeer).toHaveBeenCalledOnce()
  expect(env.seenOnPeer).toHaveBeenCalledWith(env.WELCOME_VERSION)
  expect(env.shouldShowWelcome()).toBe(false)
  expect(document.cookie).toBe('')
  expect(Array.from(env.storage.entries())).toEqual([['welcome_shown_version', env.WELCOME_VERSION]])
})

it('skips the bridge for mobile and when this homepage tour was already completed', async () => {
  const { WELCOME_VERSION: version } = await setup()
  for (const state of [
    { mobile: true }, { seen: version }, { seen: version, cookies: 'tonks_consent=allow; tonks_notice=' + version },
  ]) {
    const env = await setup(state)
    expect(await env.resolveWelcome()).toBe(false)
    expect(env.seenOnPeer).not.toHaveBeenCalled()
  }
})

it('does not treat an orphaned notice cookie as consent and fails open if the peer is offline', async () => {
  const { WELCOME_VERSION: version } = await setup()
  const env = await setup({ cookies: 'tonks_notice=' + version })
  env.seenOnPeer.mockRejectedValue(new Error('offline'))
  expect(await env.resolveWelcome()).toBe(true)
  expect(env.storage.get('welcome_shown_version')).toBe('')
  expect(env.hasWelcomeConsent()).toBe(false)
})

it('keeps the dev preview independent of prior choices', async () => {
  const env = await setup({ preview: true })
  document.cookie = 'tonks_consent=allow; tonks_notice=' + env.WELCOME_VERSION
  expect(env.hasWelcomeConsent()).toBe(false)
  expect(await env.resolveWelcome()).toBe(true)
  expect(env.seenOnPeer).not.toHaveBeenCalled()
  expect(env.storage.get('welcome_shown_version')).toBe('')
})

it('checks again when the visitor returns from a blog that just declined', async () => {
  const env = await setup()
  env.seenOnPeer.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect(await env.resolveWelcome()).toBe(true)
  expect(await env.resolveWelcome(true)).toBe(false)
  expect(env.seenOnPeer).toHaveBeenCalledTimes(2)
  expect(env.storage.get('welcome_shown_version')).toBe(env.WELCOME_VERSION)
  expect(document.cookie).toBe('')
})

it('keeps the home tour after blog consent, marking it only after completion', async () => {
  const env = await setup()
  const cookies = 'tonks_consent=allow; tonks_notice=' + env.WELCOME_VERSION
  document.cookie = cookies
  expect(env.hasWelcomeConsent()).toBe(true)
  expect(env.shouldShowWelcome()).toBe(true)
  expect(await env.resolveWelcome()).toBe(true)
  expect(await env.resolveWelcome(true)).toBe(true)
  expect(env.seenOnPeer).not.toHaveBeenCalled()
  expect(env.storage.get(env.WELCOME_LS_KEY)).toBe('')
  env.markWelcomeSeen()
  expect(await env.resolveWelcome()).toBe(false)
  expect(document.cookie).toBe(cookies)
})

it('keeps the tour if the blog agrees during a peer check', async () => {
  const env = await setup()
  env.seenOnPeer.mockResolvedValue(true)
  const check = env.resolveWelcome()
  document.cookie = 'tonks_consent=allow; tonks_notice=' + env.WELCOME_VERSION
  expect(await check).toBe(true)
  expect(env.storage.get(env.WELCOME_LS_KEY)).toBe('')
})

it('asks again for a new notice or after consent expires', async () => {
  const env = await setup({ cookies: 'tonks_consent=allow; tonks_notice=old', seen: 'old' })
  env.seenOnPeer.mockResolvedValue(false)
  expect(await env.resolveWelcome()).toBe(true)
  expect(env.hasWelcomeConsent()).toBe(false)
  document.cookie = 'tonks_notice=' + env.WELCOME_VERSION
  expect(env.hasWelcomeConsent()).toBe(false)
})
