export type Occasion =
  | 'outgoing' | 'signal' | 'new_song' | 'return' | 'anniversary' | 'birthday'
  | 'spring' | 'christmas' | 'new_year'

const storageKey = 'nichika_call_invites_v1'
const twoWeeks = 14 * 86_400_000

interface Visits {
  lastSeen?: number
  songs: string[]
  offeredDay?: string
  returnDay?: string
  songDay?: string
}

// Match the local day used by the visitor calendar and the terminal uptime.
function localDay(now: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-')
}

function springFestival(now: Date, day: string) {
  if (now.getMonth() > 1) return false
  // Some ICU builds place the new moon a day off. See the Hong Kong Observatory
  // Gregorian-Lunar Calendar Conversion Tables for 2027 and 2030 (2027e.pdf, 2030e.pdf).
  if (now.getFullYear() === 2027) return day === '2027-02-06'
  if (now.getFullYear() === 2030) return day === '2030-02-03'
  try {
    const lunar = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' })
    if (lunar.resolvedOptions().calendar !== 'chinese') return false
    const parts = lunar.formatToParts(now)
    return ['month', 'day'].every(type => parts.some(p => p.type === type && p.value === '1'))
  } catch { return false }
}

function readVisits(): Visits {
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

// Only check for the administrator. Keep visit dates and public filenames on this
// device. An empty list can just mean the playlist has not finished loading yet.
export function checkOccasion({ birthday, songs, now = new Date() }: {
  birthday: boolean; songs: string[]; now?: Date
}): Occasion | null {
  if (!Number.isFinite(now.getTime())) return null
  const day = localDay(now)
  const monthDay = day.slice(5)
  try {
    const visits = readVisits()
    if (typeof visits.lastSeen === 'number' && now.getTime() - visits.lastSeen >= twoWeeks) {
      visits.returnDay = day
    }
    visits.lastSeen = now.getTime()
    if (songs.length) {
      const known = new Set(visits.songs)
      for (const name of songs) if (name) known.add(name)
      if (visits.songs.length && known.size > visits.songs.length) visits.songDay = day
      visits.songs = [...known]
    }
    // Advance the baseline even on days when another invitation already won.
    localStorage.setItem(storageKey, JSON.stringify(visits))
    if (visits.offeredDay === day) return null
    if (birthday) return 'birthday'
    if (springFestival(now, day)) return 'spring'
    if (monthDay === '09-11' && now.getFullYear() > 2025) return 'anniversary'
    if (monthDay === '12-25') return 'christmas'
    if (monthDay === '01-01') return 'new_year'
    if (visits.returnDay === day) return 'return'
    if (visits.songDay === day) return 'new_song'
  } catch { /* Without storage, stay quiet rather than ringing every reload. */ }
  return null
}

// Consume today's invitation only once it is shown, even if it is declined.
// No birthday or conversation text is stored.
export function markOffered(event: Occasion, now = new Date()): void {
  if (event === 'outgoing' || !Number.isFinite(now.getTime())) return
  try {
    const visits = readVisits()
    visits.offeredDay = localDay(now)
    localStorage.setItem(storageKey, JSON.stringify(visits))
  } catch { /* The user may have disabled storage since the check. */ }
}
