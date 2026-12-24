import { afterEach, describe, expect, it, vi } from 'vitest'

async function setup(mobile = false) {
  vi.resetModules()
  const storage = new Map<string, string>()
  const writes: string[] = []
  const read = vi.fn(() => 'tonks_theme=light; unrelated=value')
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { hostname: 'tonks.top' },
    matchMedia: () => ({ matches: mobile }),
  }))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  vi.stubGlobal('document', {
    get cookie() { return read() },
    set cookie(value: string) { writes.push(value) },
  })
  return { storage, read, writes, ...await import('./cookiePreference') }
}

afterEach(() => vi.unstubAllGlobals())

describe('home cookie preference', () => {
  it('keeps the first desktop visit local until the visitor chooses', async () => {
    const env = await setup()
    expect(env.readSharedCookie('tonks_theme')).toBe('')
    env.writeSharedCookie('tonks_theme', 'dark')
    expect(env.read).not.toHaveBeenCalled()
    expect(env.writes).toHaveLength(0)

    env.setCookiePreference(true)
    expect(env.readSharedCookie('tonks_theme')).toBe('light')
    env.writeSharedCookie('tonks_theme', 'dark')
    expect(env.writes).toEqual(['tonks_theme=dark; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.tonks.top; Secure'])
  })

  it('expires only site cookies, keeps local identity, and honours refusal after reload', async () => {
    const env = await setup()
    const identity = 'a'.repeat(32)
    env.storage.set('tonks_community_identity', identity)
    env.setCookiePreference(false)
    expect(env.writes).toHaveLength(8)
    for (const name of ['tonks_theme', 'tonks_community_identity', 'tonks_community_profile', 'tonks_friend_application_tokens']) {
      const deletion = name + '=; Path=/; Max-Age=0; SameSite=Lax'
      expect(env.writes).toContain(deletion)
      expect(env.writes).toContain(deletion + '; Domain=.tonks.top; Secure')
    }

    vi.resetModules()
    env.writes.length = 0
    const community = await import('./community-identity')
    const friends = await import('./friend-application-tracking')
    expect(community.getCommunityIdentityToken()).toBe(identity)
    community.saveCommunityProfile({ nickname: 'visitor', email: '', website: '' })
    expect(community.getCommunityProfile().nickname).toBe('visitor')
    friends.rememberFriendApplicationToken('x'.repeat(32))
    expect(friends.readFriendApplicationTokens()).toEqual(['x'.repeat(32)])
    expect(env.read).not.toHaveBeenCalled()
    expect(env.writes).toHaveLength(0)
  })

  it('retains mobile defaults unless this browser already declined', async () => {
    const env = await setup(true)
    expect(env.readSharedCookie('tonks_theme')).toBe('light')
    env.setCookiePreference(false)
    expect(env.readSharedCookie('tonks_theme')).toBe('')
  })

  it('falls back to the current tab when local storage is blocked', async () => {
    const env = await setup()
    const blocked = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    env.setCookiePreference(false)
    env.writes.length = 0
    env.writeSharedCookie('tonks_theme', 'dark')
    expect(env.writes).toHaveLength(0)
    expect(env.readSharedCookie('tonks_theme')).toBe('')
  })
})
