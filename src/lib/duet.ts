import type { LyricLine } from './lrc'
import { MOUTH_FPS } from './performances'

export interface DuetPart {
  lines: LyricLine[]
  mouth: Uint8Array
}

export interface Duet {
  // Only the desktop Spine player validates this optional voice detail.
  nichika: DuetPart & { performance?: unknown }
  priestess: DuetPart
  harmony?: DuetPart
}

export function isDuetArtist(artist = '') {
  const names = artist.split(/[,，]/).map(name => name.trim()).filter(Boolean)
  return names.includes('七草日花') && names.some(name => name !== '七草日花')
}

function decode(value: string) {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0))
}

function parsePart(data: unknown): DuetPart | null {
  if (!data || typeof data !== 'object' || !('mouth' in data) ||
      typeof data.mouth !== 'string' || !data.mouth || !('lines' in data) ||
      !Array.isArray(data.lines) || !data.lines.length) return null
  const mouth = decode(data.mouth)
  if (!mouth.length) return null
  const lines: LyricLine[] = []
  let previousEnd = 0
  for (const line of data.lines) {
    if (!Array.isArray(line) || line.length !== 3) return null
    const [start, end, text] = line
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < previousEnd ||
        end <= start || end > Math.ceil(mouth.length * 1000 / MOUTH_FPS) ||
        typeof text !== 'string' || !text.trim()) return null
    lines.push({ time: start / 1000, end: end / 1000, texts: [text] })
    previousEnd = end
  }
  return { lines, mouth }
}

// First line only. The rest is an ordinary LRC usable without duet support.
// All voice envelopes are unsigned 24 Hz tracks on the song's audio clock.
export function parseDuetLrc(raw: string): Duet | null {
  const head = /^\uFEFF?\[tonks-duet-v1:([A-Za-z0-9+/]+=*)\][ \t]*\r?(?:\n|$)/.exec(raw)
  if (!head || head[1].length > 512 * 1024) return null
  try {
    const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(head[1])))
    const nichika = parsePart(json.nichika)
    const priestess = parsePart(json.priestess)
    if (!nichika || !priestess || nichika.mouth.length !== priestess.mouth.length) return null
    const parts: Duet = { nichika, priestess }
    if (json.nichika.performance !== undefined) parts.nichika.performance = json.nichika.performance
    // Optional backing cues must never invalidate an otherwise playable duo.
    if (json.harmony) {
      try {
        const harmony = parsePart(json.harmony)
        if (harmony?.mouth.length === nichika.mouth.length) parts.harmony = harmony
      } catch { /* malformed base64 in the optional track */ }
    }
    return parts
  } catch {
    return null
  }
}
