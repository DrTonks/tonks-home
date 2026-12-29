import { LYRIC_HOLD_SECONDS, type LyricLine } from '@/lib/lrc'
import { phraseShape, type SingingShape } from './singingViseme'

type Cue = readonly [line: number, from: number, until: number, shape: SingingShape]
export type SingingLine = LyricLine & { sustain?: Cue }

// Optional per-recording refinements, in media seconds. Match the envelope
// version and original LRC timestamp so a replacement take falls back to
// automatic shaping. Never change the stored lyrics or another pet's part.
export const moonTake = '729847f8f527fbc7d1d9'
const recordings: Record<string, readonly Cue[]> = {
  // Talking to the Moon, +4. Sustains and shorter echoes from the mix session.
  [moonTake]: [
    [44.51, 46.457, 50.885, 'round'],
    [51.40, 53.018, 58.195, 'round'],
    [70.58, 72.332, 74.285, 'round'],
    [116.74, 118.798, 123.263, 'round'],
    [123.32, 125.381, 130.608, 'round'],
    [142.92, 144.623, 146.012, 'round'],
    [167.32, 171.416, 175.680, 'round'],
    [175.57, 177.969, 183.187, 'round'],
    [195.42, 197.280, 199.269, 'round'],
  ],
}

// Audible lead vocalises in the backing-heavy bridge. Only run between the
// two matching lyric anchors with their measured rest, never over new words.
const vocalises = [
  [70.58, 74.285, 79.64, 75.33, 78.39],
  [154.57, 158.35, 167.32, 160.35, 162.72],
  [154.57, 158.35, 167.32, 163.74, 165.88],
  [195.42, 199.269, 204.41, 200.26, 203.27],
] as const

export function withVocalises(lines: SingingLine[], version?: string | null): SingingLine[] {
  if (version !== moonTake) return lines
  const rows: SingingLine[] = []
  for (const [i, line] of lines.entries()) {
    rows.push(line)
    for (const [anchor, stop, next, time, end] of vocalises) {
      if (line.time === anchor && line.end === stop && lines[i + 1]?.time === next) {
        rows.push({ time, end, texts: [], sustain: [time, time, end, 'open'] })
      }
    }
  }
  return rows
}

export function singingLines(lines: LyricLine[], version?: string | null): SingingLine[] {
  if (!version || !Object.prototype.hasOwnProperty.call(recordings, version)) return lines
  const cues = recordings[version]!
  return lines.map((line, i) => {
    const cue = cues.find(([at]) => Math.abs(at - line.time) < .005)
    if (!cue || phraseShape(line.texts[0] ?? '') !== cue[3]) return line
    // Two long notes run just beyond the generic seven-second line timeout.
    // Explicit duet cutoffs and the next lyric always take precedence.
    const end = line.end ?? Math.min(lines[i + 1]?.time ?? Infinity, Math.max(line.time + LYRIC_HOLD_SECONDS, cue[2]))
    return { ...line, end, sustain: cue }
  })
}
