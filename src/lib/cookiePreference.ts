// The consent cookie is the sole authority. A local "allow" from an older
// visit must never restore access after a refusal on the other site.
// Keep the inline theme bootstrap in index.html in sync with this check.
const names = [
  'tonks_theme',
  'tonks_community_identity',
  'tonks_community_profile',
  'tonks_friend_application_tokens',
  'tonks_notice',
] as const
type CookieName = typeof names[number]

function allowed(cookies: string[]) {
  return cookies.includes('tonks_consent=allow')
}

function sharedDomain() {
  const host = window.location.hostname
  return host === 'tonks.top' || host === 'blog.tonks.top'
}

export function readSharedCookie(name: CookieName): string {
  try {
    const cookies = document.cookie.split(/;\s*/)
    if (!allowed(cookies)) return ''
    const prefix = name + '='
    const entry = cookies.find(value => value.startsWith(prefix))
    return entry ? decodeURIComponent(entry.slice(prefix.length)) : ''
  } catch { return '' }
}

function store(name: CookieName | 'tonks_consent', value: string, shared: boolean) {
  const scope = shared ? '; Domain=.tonks.top; Secure' : ''
  const seconds = value ? 31536000 : 0
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${seconds}; SameSite=Lax${scope}`
  } catch { /* Cookies may be disabled even when local storage works. */ }
}

export function writeSharedCookie(name: CookieName, value: string): void {
  try {
    if (allowed(document.cookie.split(/;\s*/))) store(name, value, sharedDomain())
  } catch { /* Local data remains available. */ }
}

export function setCookiePreference(allow: boolean, version: string): void {
  try { localStorage.removeItem('tonks_home_cookie_preference') } catch { /* legacy preference */ }
  const shared = sharedDomain()
  if (allow) {
    store('tonks_consent', 'allow', shared)
    writeSharedCookie('tonks_notice', version)
    window.dispatchEvent(new Event('tonks:cookie-allowed'))
    return
  }
  // Expire only our cookies. No shared marker for refusals.
  for (const name of ['tonks_consent', ...names] as const) {
    store(name, '', false)
    if (shared) store(name, '', true)
  }
}
