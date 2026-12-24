import { isDesktopWelcome } from './welcomePolicy'

// Rejection must not need a cookie of its own. Keep this origin's local data.
// Keep the inline theme bootstrap in index.html in sync with this preference.
const preferenceKey = 'tonks_home_cookie_preference'
const names = [
  'tonks_theme',
  'tonks_community_identity',
  'tonks_community_profile',
  'tonks_friend_application_tokens',
] as const
type CookieName = typeof names[number]
let tabChoice: boolean | undefined
let mobileDefault: boolean | undefined

function allowed(): boolean {
  if (tabChoice !== undefined) return tabChoice
  try {
    const choice = localStorage.getItem(preferenceKey)
    if (choice !== null) return choice === 'allow'
  } catch { return false }
  // The mobile site has no welcome dialog. A previous refusal still applies.
  return mobileDefault ??= !isDesktopWelcome()
}

function sharedDomain() {
  const host = window.location.hostname
  return host === 'tonks.top' || host.endsWith('.tonks.top')
}

export function readSharedCookie(name: CookieName): string {
  if (!allowed()) return ''
  const prefix = `${name}=`
  try {
    const entry = document.cookie.split('; ').find(value => value.startsWith(prefix))
    return entry ? decodeURIComponent(entry.slice(prefix.length)) : ''
  } catch { return '' }
}

function store(name: CookieName, value: string, seconds: number, shared: boolean) {
  const scope = shared ? '; Domain=.tonks.top; Secure' : ''
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${seconds}; SameSite=Lax${scope}`
  } catch { /* Cookies may be disabled even when local storage works. */ }
}

export function writeSharedCookie(name: CookieName, value: string): void {
  if (allowed()) store(name, value, value ? 31536000 : 0, sharedDomain())
}

export function setCookiePreference(allow: boolean): void {
  try {
    localStorage.setItem(preferenceKey, allow ? 'allow' : 'deny')
    tabChoice = undefined
  } catch { tabChoice = allow }

  if (allow) {
    window.dispatchEvent(new Event('tonks:cookie-allowed'))
    return
  }
  // Expire exactly our four known values, both legacy host-only and shared.
  for (const name of names) {
    store(name, '', 0, false)
    if (sharedDomain()) store(name, '', 0, true)
  }
}
