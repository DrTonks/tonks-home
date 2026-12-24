import { expect, it } from 'vitest'
import { makeCues } from './typewriter'
import { lines } from './lines'

it('keeps combined characters intact and leaves more time for pauses', () => {
  const cues = makeCues('你👩‍🎤！好')
  expect(cues.map(c => c.end)).toEqual([1, 6, 7, 8])
  expect(cues[2]?.pause).toBe(true)
  expect(cues[3]!.time - cues[2]!.time).toBeGreaterThan(cues[1]!.time - cues[0]!.time)
})
it('defines a farewell before the host changes, then an explicit cookie fork', () => {
  const keys = lines.map(line => 'cue' in line ? line.cue : undefined)
  expect(keys.indexOf('farewell')).toBe(lines.findIndex(line => 'pose' in line) - 1)
  expect(keys.slice(-2)).toEqual(['cookies', 'declined'])
  for (const line of lines) expect(makeCues(line.text).at(-1)?.end).toBe(line.text.length)
})
