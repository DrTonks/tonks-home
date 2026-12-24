// Increment only when returning visitors need to see the notice again.
export const WELCOME_VERSION = '1.4'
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
  try { return localStorage.getItem(WELCOME_LS_KEY) !== WELCOME_VERSION }
  catch { return true }
}

export const loadWelcomeDialog = () => import('@/components/layout/WelcomeDialog.vue')

// Only called for the desktop welcome. Keep preview overrides local to development.
export function loadWelcomeVoice() {
  if (import.meta.env.VITE_WELCOME_VOICE === 'false') return
  if (isWelcomePreview() && new URLSearchParams(location.search).get('voice') === '0') return
  return import('@/components/layout/welcome/voicePreview')
}
