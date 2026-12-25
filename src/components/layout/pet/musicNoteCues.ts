import { LYRIC_HOLD_SECONDS, type LyricLine } from '@/lib/lrc'
import type { Duet } from '@/lib/duet'

const MIN_BREAK = 7
const MIN_INTERVAL = 30
const DELAY = 1.25
const DURATION = 2.4

// Precompute once per score. A duet partner's solo is never an interlude.
// Assign one bubble per break, alternating singers when both are on stage.
export function musicNoteCues(
  lines: LyricLine[], hasLyrics: boolean, duet: Duet | null | undefined, part: 'nichika' | 'priestess',
) {
  if (!duet && !hasLyrics) return [DELAY]
  const timeline = duet
    ? [...duet.nichika.lines, ...duet.priestess.lines, ...(duet.harmony?.lines ?? [])].sort((a, b) => a.time - b.time)
    : lines
  const cues: number[] = []
  let end = 0
  let previous = -Infinity
  let speaker: keyof Duet = 'nichika'
  for (const line of timeline) {
    if (line.time - end >= MIN_BREAK && end - previous >= MIN_INTERVAL) {
      if (!duet || part === speaker) cues.push(end + DELAY)
      previous = end
      speaker = speaker === 'nichika' ? 'priestess' : 'nichika'
    }
    end = Math.max(end, line.end ?? line.time + LYRIC_HOLD_SECONDS)
  }
  return cues
}

export function inNoteCue(cues: number[], time: number) {
  return cues.some(start => time >= start && time < start + DURATION)
}
