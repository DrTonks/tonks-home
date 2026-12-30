import { expect, it } from 'vitest'
import { expressionAt, expressions, tourPhase } from './performance'
import { lines, recordingFor } from './lines'

it('reveals the avatar, cards and gesture in order for both clocks', () => {
  expect([0, 420, 1570, 3099, 3100].map(ms => tourPhase(ms))).toEqual([0, 1, 2, 2, 3])
  // A revealed subtitle must not outrun the Japanese audio.
  expect([0, .86, 3.42, 3.43, 10.23, 10.24].map(t => tourPhase(9999, t))).toEqual([0, 1, 1, 2, 2, 3])
})

it('tracks the recorded hello even when all the text is already visible', () => {
  const hello = lines.find(line => line.cue === 'hello')!.text
  const beats = expressions('hello')
  expect(expressionAt(beats, hello, 4)?.face).toBe('shy')
  expect(expressionAt(beats, hello, 12.4)?.face).toBe('smile2')
  expect(expressionAt(beats, hello)?.face).toBe('excite')
  expect(expressionAt(beats, '画风')?.face).toBe('shy')
})

it('keeps silent expressions in dialogue order, including unavailable weather', () => {
  for (const line of lines) {
    if (!('pose' in line)) {
      expect(expressions(line.cue)).toEqual([])
      continue
    }
    const versions = 'unavailable' in line
      ? [[line.text, 'sun'], [line.unavailable, 'unavailable']] as const
      : [[line.text, recordingFor(line.cue)]] as const
    for (const [text, name] of versions) {
      const beats = expressions(line.cue, name)
      expect(beats[0]?.at).toBe(0)
      let last = -1
      for (const beat of beats) {
        expect(beat.at).toBeGreaterThan(last)
        last = beat.at
        const start = text.indexOf(beat.word)
        expect(start, beat.word).toBeGreaterThanOrEqual(0)
        expect(expressionAt(beats, text.slice(0, start + beat.word.length))).toBe(beat)
      }
    }
  }
})
