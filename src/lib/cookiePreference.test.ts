import { afterEach, describe, expect, it, vi } from 'vitest'

async function setup(mobile = false) {
  vi.resetModules()
  const storage = new Map<string, string>()
  const writes: string[] = []
  const cookies = new Map([['tonks_theme', 'light'], ['unrelated', 'value']])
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
    get cookie() { return Array.from(cookies, ([k, v]) => k + '=' + v).join('; ') },
    set cookie(line: string) {
      const [key, value] = line.split(';')[0].split('=')
      if (line.includes('Max-Age=0;')) cookies.delete(key)
      else cookies.set(key, value)
      writes.push(line)
    },
  })
  return { storage, cookies, writes, ...await import('./cookiePreference') }
}

afterEach(() => vi.unstubAllGlobals())

describe('home cookie preference', () => {
  it.each([true, false])('requires explicit consent even with legacy settings (mobile=%s)', async mobile => {
    const env = await setup(mobile)
    env.storage.set('tonks_home_cookie_preference', 'allow')
    expect(env.readSharedCookie('tonks_theme')).toBe('')
    env.writeSharedCookie('tonks_theme', 'dark')
    expect(env.writes).toHaveLength(0)

    env.setCookiePreference(true, '1.5')
    expect(env.readSharedCookie('tonks_theme')).toBe('light')
    env.writeSharedCookie('tonks_theme', 'dark')
    const scope = '; Path=/; Max-Age=31536000; SameSite=Lax; Domain=.tonks.top; Secure'
    expect(env.writes).toEqual(['tonks_consent=allow' + scope, 'tonks_notice=1.5' + scope, 'tonks_theme=dark' + scope])
  })

  it('expires only site cookies, keeps local identity, and honours refusal after reload', async () => {
    const env = await setup()
    const identity = 'a'.repeat(32)
    env.storage.set('tonks_community_identity', identity)
    env.setCookiePreference(false, '1.5')
    expect(env.writes).toHaveLength(12)
    for (const name of ['tonks_consent', 'tonks_notice', 'tonks_theme', 'tonks_community_identity', 'tonks_community_profile', 'tonks_friend_application_tokens']) {
      const deletion = name + '=; Path=/; Max-Age=0; SameSite=Lax'
      expect(env.writes).toContain(deletion)
      expect(env.writes).toContain(deletion + '; Domain=.tonks.top; Secure')
    }

    expect([...env.cookies.keys()]).toEqual(['unrelated'])
    vi.resetModules()
    env.writes.length = 0
    const community = await import('./community-identity')
    const friends = await import('./friend-application-tracking')
    expect(community.getCommunityIdentityToken()).toBe(identity)
    community.saveCommunityProfile({ nickname: 'visitor', email: '', website: '' })
    expect(community.getCommunityProfile().nickname).toBe('visitor')
    friends.rememberFriendApplicationToken('x'.repeat(32))
    expect(friends.readFriendApplicationTokens()).toEqual(['x'.repeat(32)])
    expect(env.writes).toHaveLength(0)
  })

  it('exports existing data on consent without replacing a blog identity or creating a new one', async () => {
    const env = await setup()
    const { syncExistingCommunityIdentity } = await import('./community-identity')
    const { syncFriendApplicationTokens } = await import('./friend-application-tracking')
    env.setCookiePreference(true, '1.5')
    syncExistingCommunityIdentity()
    syncFriendApplicationTokens()
    expect(env.cookies.has('tonks_community_identity')).toBe(false)
    expect(env.cookies.has('tonks_friend_application_tokens')).toBe(false)
    const existing = 'a'.repeat(32)
    const progress = JSON.stringify(['x'.repeat(32)])
    env.storage.set('tonks_community_identity', existing)
    env.storage.set('tonks_community_profile', JSON.stringify({ nickname: 'visitor' }))
    env.storage.set('tonks_friend_application_tokens', progress)
    syncExistingCommunityIdentity()
    syncFriendApplicationTokens()
    expect(env.cookies.get('tonks_community_identity')).toBe(existing)
    expect(decodeURIComponent(env.cookies.get('tonks_community_profile')!)).toContain('visitor')
    expect(decodeURIComponent(env.cookies.get('tonks_friend_application_tokens')!)).toBe(progress)

    const blog = 'b'.repeat(32)
    env.cookies.set('tonks_community_identity', blog)
    syncExistingCommunityIdentity()
    expect(env.cookies.get('tonks_community_identity')).toBe(blog)
    expect(env.storage.get('tonks_community_identity')).toBe(blog)
  })

  it('responds to a blog opt-in or revocation without reloading the home tab', async () => {
    const env = await setup()
    env.cookies.set('tonks_consent', 'allow')
    expect(env.readSharedCookie('tonks_theme')).toBe('light')
    env.cookies.delete('tonks_consent')
    expect(env.readSharedCookie('tonks_theme')).toBe('')
    env.writeSharedCookie('tonks_theme', 'dark')
    expect(env.writes).toHaveLength(0)
  })

  it('fails closed when storage and cookies are blocked', async () => {
    const env = await setup()
    const blocked = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    vi.stubGlobal('document', Object.defineProperty({}, 'cookie', { get: blocked, set: blocked }))
    env.setCookiePreference(true, '1.5')
    env.writeSharedCookie('tonks_theme', 'dark')
    expect(env.writes).toHaveLength(0)
    expect(env.readSharedCookie('tonks_theme')).toBe('')
  })
})
