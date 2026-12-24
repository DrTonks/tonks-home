import { readSharedCookie } from './cookiePreference'
import { seenOnPeer } from './noticeBridge'

// Increment on both sites when returning visitors need to see the notice again.
export const WELCOME_VERSION = '1.5'
export const WELCOME_LS_KEY = 'welcome_shown_version'

export function isDesktopWelcome(): boolean {
  return !window.matchMedia('(max-width: 768px), (hover: none) and (pointer: coarse)').matches
}

export function isWelcomePreview() {
  return import.meta.env.DEV && new URLSearchParams(location.search).get('welcome') === '1'
}

export function shouldShowWelcome() {
  if (!isDesktopWelcome()) return false
  if (isWelcomePreview()) return true
  try {
    if (localStorage.getItem(WELCOME_LS_KEY) === WELCOME_VERSION) return false
  } catch { /* The shared notice can still settle the question. */ }
  if (readSharedCookie('tonks_notice') !== WELCOME_VERSION) return true
  markSeen()
  return false
}

function markSeen() {
  try { localStorage.setItem(WELCOME_LS_KEY, WELCOME_VERSION) } catch { /* Current visit only. */ }
}

// The loading screen and router share a single bounded check. A positive
// answer records only the notice version, never a cookie preference.
let peerCheck: Promise<boolean> | undefined
export async function resolveWelcome(refresh = false): Promise<boolean> {
  if (!shouldShowWelcome()) return false
  if (isWelcomePreview()) return true
  if (refresh || !peerCheck) {
    peerCheck = seenOnPeer(WELCOME_VERSION).catch(() => false)
  }
  if (await peerCheck) {
    markSeen()
    return false
  }
  return shouldShowWelcome()
}

export const loadWelcomeDialog = () => import('@/components/layout/WelcomeDialog.vue')

// Only called for the desktop welcome. Keep preview overrides local to development.
export function loadWelcomeVoice() {
  if (import.meta.env.VITE_WELCOME_VOICE === 'false') return
  if (isWelcomePreview() && new URLSearchParams(location.search).get('voice') === '0') return
  return import('@/components/layout/welcome/voicePreview')
}
