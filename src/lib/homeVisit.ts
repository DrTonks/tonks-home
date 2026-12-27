const storageKey = 'nichika_call_invites_v1'
const twoWeeks = 14 * 86_400_000

interface Visits {
  lastSeen?: number
  songs: string[]
  includesVersions?: boolean
  offeredDay?: string
  returnDay?: string
  songDay?: string
}

// Match the local day used by the visitor calendar and the terminal uptime.
export function localDay(now: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-')
}

export function readVisits(): Visits {
  const raw = localStorage.getItem(storageKey)
  if (raw) {
    try {
      const data = JSON.parse(raw)
      if (Array.isArray(data?.songs) && data.songs.every((s: unknown) => typeof s === 'string')) {
        return data
      }
    } catch { /* Rebuild a damaged record without announcing the entire library. */ }
  }
  return { songs: [] }
}

export function saveVisits(visits: Visits) {
  localStorage.setItem(storageKey, JSON.stringify(visits))
}

export function noteVisit(visits: Visits, now: Date) {
  if (typeof visits.lastSeen === 'number' && now.getTime() - visits.lastSeen >= twoWeeks) {
    visits.returnDay = localDay(now)
  }
  visits.lastSeen = now.getTime()
}

// Keep the clock independent of the logged-in state, pet and desktop layout.
// A background tab is not a visit. Record the end of a long foreground stay too.
export function recordHomeVisit() {
  let visible = false
  function update() {
    const wasVisible = visible
    visible = !document.hidden
    if (!visible && !wasVisible) return
    try {
      const visits = readVisits()
      if (visible) noteVisit(visits, new Date())
      else visits.lastSeen = Date.now()
      saveVisits(visits)
    } catch { /* Local storage may be unavailable. */ }
  }
  update()
  document.addEventListener('visibilitychange', update)
  return () => document.removeEventListener('visibilitychange', update)
}
