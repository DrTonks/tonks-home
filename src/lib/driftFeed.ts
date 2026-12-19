// Reuse the opening request once. Neither the splash nor auto-expand waits for the network.
function requestFeed(signal: AbortSignal) {
  return fetch('/api/blog/community/drift', { credentials: 'omit', signal })
    .then(async (response) => {
      if (!response.ok) return []
      const data = await response.json()
      return Array.isArray(data.items) ? data.items : []
    })
    .catch(() => [])
}

let opening: { at: number; result: ReturnType<typeof requestFeed> } | undefined

export function restoresHome() {
  try {
    return localStorage.getItem('home_expanded') === '1'
  } catch {
    return false
  }
}

export function preloadDrift() {
  if (
    !restoresHome() ||
    document.hidden ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    new URLSearchParams(location.search).get('open') === 'community'
  )
    return
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 10000)
  opening = {
    at: performance.now(),
    result: requestFeed(controller.signal).finally(() => clearTimeout(timeout)),
  }
}

export function readDrift(signal: AbortSignal) {
  const cached = opening
  opening = undefined
  if (cached && performance.now() - cached.at < 300_000) return cached.result
  return requestFeed(signal)
}
