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
  // The blog has a short consent prompt, not the homepage tour.
  try { return localStorage.getItem(WELCOME_LS_KEY) !== WELCOME_VERSION }
  catch { return true }
}

// readSharedCookie also requires an explicit tonks_consent=allow.
export function hasWelcomeConsent() {
  return !isWelcomePreview() && readSharedCookie('tonks_notice') === WELCOME_VERSION
}

export function markWelcomeSeen() {
  try { localStorage.setItem(WELCOME_LS_KEY, WELCOME_VERSION) } catch { /* Current visit only. */ }
}

// Keep the existing no-cookie path for a blog refusal. An acknowledgement
// from the bridge alone never grants sharing or reopens a declined prompt.
let peerCheck: Promise<boolean> | undefined
export async function resolveWelcome(refresh = false): Promise<boolean> {
  if (!shouldShowWelcome()) return false
  if (isWelcomePreview() || hasWelcomeConsent()) return true
  if (refresh || !peerCheck) {
    peerCheck = seenOnPeer(WELCOME_VERSION).catch(() => false)
  }
  const peerSeen = await peerCheck
  // Consent may have changed in another tab while the iframe was loading.
  if (peerSeen && !hasWelcomeConsent()) {
    markWelcomeSeen()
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
