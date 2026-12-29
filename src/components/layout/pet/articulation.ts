import { sampleMouth } from '@/lib/lip-sync'
import type { LyricLine } from '@/lib/lrc'
import type { MouthCue } from './singingScore'
import type { SingingLine } from './singingCues'

type Range = [number, number]
export type Articulation = {
  lines: Map<number, { cues: MouthCue[]; accents: Range[] }>
  breaths: Range[]
  vocalises: SingingLine[]
}
const forms = new Set(['round', 'oval', 'wide', 'soft', 'open', 'closed'])
const marker = '\n[tonks-voice-v1:'

// The server appends this optional, bounded record only for a versioned take.
// A bad or stale record never breaks playback or the basic vowel estimator.
export function readArticulation(raw: string, lyrics: LyricLine[]): Articulation | undefined {
  const pos = raw.lastIndexOf(marker)
  if (pos < 0 || raw.length - pos > 524320) return
  const body = raw.slice(pos + marker.length).trimEnd()
  if (!body.endsWith(']')) return
  try {
    return parseArticulation(JSON.parse(body.slice(0, -1)), lyrics, 'solo')
  } catch { return }
}

// The duet header already defines every audible interval and embeds a masked
// envelope per role. Its optional refinement may only shape existing lines.
export function parseArticulation(
  data: unknown, lyrics: LyricLine[], source: 'solo' | 'duet',
): Articulation | undefined {
  if (!data || typeof data !== 'object' || !('rows' in data) || !('breaths' in data)) return
  const { rows, breaths } = data
  const vocalises = 'vocalises' in data ? data.vocalises : []
  if (!Array.isArray(rows) || rows.length > lyrics.length || !Array.isArray(breaths) || !Array.isArray(vocalises)) return
  if (source === 'duet' && (!rows.length || breaths.length || Object.keys(data).length !== 2)) return
  try {
    const lines: Articulation['lines'] = new Map()
    function spans(list: unknown, lo: number, hi: number, shaped = false) {
      if (!Array.isArray(list) || list.length > 4096) throw Error('Invalid spans')
      for (const item of list) {
        if (!Array.isArray(item) || item.length !== (shaped ? 3 : 2) ||
          !Number.isSafeInteger(item[0]) || !Number.isSafeInteger(item[1]) ||
          item[0] < lo || item[0] >= item[1] || item[1] > hi ||
          (shaped && !forms.has(item[2]))) throw Error('Invalid cue')
        lo = item[1]
      }
    }
    spans(breaths, 0, 3600000)
    let previous = -1
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 3) return
      const [i, phones, accents] = row
      if (!Number.isInteger(i) || i <= previous || !phones?.length) return
      const line = lyrics[i]
      if (!line || line.end == null || lines.has(line.time)) return
      previous = i
      const start = Math.round(line.time * 1000), end = Math.round(line.end * 1000)
      spans(phones, start, end, true)
      spans(accents, start, end)
      const cues: MouthCue[] = []
      for (const [from, until, shape] of phones) cues.push({ from: from / 1000, until: until / 1000, shape })
      lines.set(line.time, { cues, accents })
    }
    // Keep silent text out of the public lyric timeline. Only an authored gap
    // bracketed by real lines can carry a wordless solo.
    spans(vocalises, 0, 3600000, true)
    const solos: SingingLine[] = []
    let gap = 0
    for (const [from, until, shape] of vocalises) {
      while (gap + 1 < lyrics.length && Math.round(lyrics[gap + 1]!.time * 1000) <= from) gap++
      const stop = lyrics[gap]?.end, next = lyrics[gap + 1]?.time
      if (stop == null || next == null || Math.round(stop * 1000) > from || Math.round(next * 1000) < until ||
          shape === 'closed' || breaths.some(([a, b]: Range) => a < until && b > from)) return
      const time = from / 1000, end = until / 1000
      solos.push({ time, end, texts: [], sustain: [time, time, end, shape] })
    }
    return { lines, breaths, vocalises: solos }
  } catch { return }
}

function active(spans: Range[], ms: number) {
  let lo = 0, hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (spans[mid]![1] <= ms) lo = mid + 1
    else hi = mid
  }
  const span = spans[lo]
  if (span && span[0] <= ms) return span
}

export function vocalWeight(track: Articulation, start: number, time: number) {
  const ms = time * 1000
  const row = track.lines.get(start)
  if (!row) return 1
  if (active(track.breaths, ms)) return 0
  const beat = active(row.accents, ms)
  return beat ? 1 + .1 * Math.min(1, (ms - beat[0]) / 60, (beat[1] - ms) / 60) : 1
}

// Driven by the media clock, never a second timer. Do not replay missed beats on seek.
export function createAccentTracker() {
  let prior = -Infinity, last = -Infinity
  let track: Articulation | undefined
  return (data: Articulation | undefined, start: number | undefined, time: number | undefined) => {
    if (time == null || !data || data !== track || time < prior || time - prior > .35) {
      track = data
      prior = time ?? -Infinity
      last = -Infinity
      return false
    }
    const previous = prior
    prior = time
    if (start == null || time - last < 2.5) return false
    const row = data.lines.get(start)
    const hit = row && active(row.accents, time * 1000)
    if (!hit || previous * 1000 >= hit[0]) return false
    last = time
    return true
  }
}

export function singingJaw(frames: Uint8Array, time: number, weight: number) {
  if (!weight) return 0
  const value = Math.min(1, sampleMouth(frames, time) * weight)
  // Reinforce a local dip, but protect sustained notes without two louder shoulders.
  if (value > .07 && value < .46) {
    const shoulders = Math.min(sampleMouth(frames, time - .1), sampleMouth(frames, time + .1))
    return Math.max(0, value - Math.max(0, shoulders - value - .09) * .83)
  }
  return value
}
