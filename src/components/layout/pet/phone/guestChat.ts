import type { Character } from './usePhone'

// One opaque ID for the two chat rooms. Keep it independent of comments,
// admin credentials and cross-site cookies, even after a visitor signs in.
const storageKey = 'tonks_guest_chat_id'
let ephemeral: string | undefined

function visitorId() {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && /^[0-9a-f]{32}$/.test(saved)) return saved
  } catch { /* Private browsing can block storage. */ }

  if (!ephemeral) {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    ephemeral = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  }
  try { localStorage.setItem(storageKey, ephemeral) } catch { /* Reuse it within this page. */ }
  return ephemeral
}

export const GUEST_MESSAGE_LENGTH = 200

export async function guestTicket(character: Character, signal: AbortSignal) {
  const response = await fetch(`/api/nichika/guest-access?mode=chat&character=${character}`, {
    method: 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { 'X-Visitor-Id': visitorId() },
  }).catch(() => { throw Error('访客聊天暂不可用，请稍后再试') })
  // A stale proxy may return its own HTML error page. Don't surface that
  // page or try the privileged endpoint if the guest service is unavailable.
  const data = await response.json().catch(() => null)
  if (!response.ok && typeof data?.message === 'string' && data.message.trim()) {
    throw Error(data.message)
  }
  if (!response.ok || data?.character !== character || typeof data.ticket !== 'string' || !data.ticket ||
      !Number.isInteger(data.remaining) || data.remaining < 1 ||
      !Number.isInteger(data.limit) || data.remaining > data.limit) {
    throw Error('访客聊天暂不可用，请稍后再试')
  }
  return { ticket: data.ticket as string, remaining: data.remaining as number, limit: data.limit as number }
}
