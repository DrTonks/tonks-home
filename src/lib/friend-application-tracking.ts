import { readSharedCookie, writeSharedCookie } from './cookiePreference'

const STORAGE_KEY = 'tonks_friend_application_tokens'
const MAX_TOKENS = 20

function normalizeTokens(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [
    ...new Set(
      value
        .map((item) => String(item || '').trim())
        .filter((item) => /^[A-Za-z0-9_-]{32,128}$/.test(item)),
    ),
  ].slice(-MAX_TOKENS)
}

function readCookieTokens(): string[] {
  try {
    return normalizeTokens(JSON.parse(readSharedCookie(STORAGE_KEY) || '[]'))
  } catch {
    return []
  }
}

export function readFriendApplicationTokens(): string[] {
  let localTokens: string[] = []
  try {
    localTokens = normalizeTokens(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'))
  } catch {
    // Ignore invalid or inaccessible local storage.
  }
  return normalizeTokens([...readCookieTokens(), ...localTokens])
}

export function syncFriendApplicationTokens(): void {
  const tokens = readFriendApplicationTokens()
  if (tokens.length) writeSharedCookie(STORAGE_KEY, JSON.stringify(tokens))
}

export function rememberFriendApplicationToken(token: string): string[] {
  const tokens = normalizeTokens([...readFriendApplicationTokens(), token])
  const value = JSON.stringify(tokens)
  try { localStorage.setItem(STORAGE_KEY, value) } catch { /* Storage is optional. */ }
  writeSharedCookie(STORAGE_KEY, value)
  return tokens
}
