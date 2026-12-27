import type { LyricLine } from '@/lib/lrc'

/**
 * The phone is a reading view. Keep the last line until the next cue starts,
 * with the first line as an intro preview. Vocal cutoffs still drive the pets.
 * Search the sorted score by audio time so seeks and repeats have no stale state.
 */
export function mobileLyricIndex(lines: readonly LyricLine[], seconds: number): number {
  if (!lines.length) return -1
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (lines[mid].time <= seconds) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo - 1)
}
