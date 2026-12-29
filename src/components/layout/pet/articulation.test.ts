import { it, expect } from 'vitest'
import { createAccentTracker, parseArticulation, readArticulation, vocalWeight } from './articulation'
import { parseLRC } from '@/lib/lrc'

const text = '[tonks-srt:1]\n[00:01.000]Listen\n[00:03.000]\n'
const lines = parseLRC(text)
const raw = (until: number, shape: string) => text +
  '[tonks-voice-v1:' + JSON.stringify({
    rows: [[0, [[1100, until, shape]], [[1100, 1500]]]], breaths: [[2400, 2600]],
  }) + ']\n'

it('keeps lyric text intact and drives the right frame after a seek', () => {
  const source = raw(1400, 'wide')
  expect(parseLRC(source)).toEqual(lines)
  const data = readArticulation(source, lines)!
  expect(data.lines.get(1)?.cues).toEqual([{ from: 1.1, until: 1.4, shape: 'wide' }])
  expect(vocalWeight(data, 1, 2.55)).toBe(0)
  expect(vocalWeight(data, 1, 2.6)).toBe(1)
  expect(vocalWeight(data, 1, 1.3)).toBeCloseTo(1.1)
  expect(vocalWeight(data, 1, 1.1)).toBe(1)
})

it('falls back on absent, truncated and out-of-line data', () => {
  for (const sample of [text, raw(1100, 'wide'), raw(1400, 'bad'), raw(3100, 'round'), raw(1400, 'round').slice(0, -3)])
    expect(readArticulation(sample, lines)).toBeUndefined()
})

it('limits duet refinement to the singer’s own indexed intervals', () => {
  const duet = (data: unknown) => parseArticulation(data, lines, 'duet')
  const first = [0, [[1100, 1900, 'soft'], [1900, 2150, 'wide']], [[1100, 1200]]]
  const valid = { rows: [first], breaths: [] }
  expect(duet(valid)?.lines.get(1)?.cues[1]).toEqual({ from: 1.9, until: 2.15, shape: 'wide' })
  for (const bad of [
    undefined, null, {}, { rows: [] }, { ...valid, breaths: [[2400, 2500]] },
    { ...valid, vocalises: [] }, { ...valid, rows: [first, first] },
    ...[[1, first[1], []], [0, [], []], [0, [[900, 1200, 'soft']], []],
      [0, [[1200, 1700, 'soft'], [1620, 1800, 'open']], []],
      [0, first[1], [[2800, 3100]]], [0, [[1800, 2100, 'unknown']], []],
    ].map(row => ({ ...valid, rows: [row] })),
  ]) expect(duet(bad)).toBeUndefined()
})

it('triggers only a fresh accent attack without replaying beats on a seek', () => {
  const data = readArticulation(raw(1400, 'wide'), lines)!
  const beat = createAccentTracker()
  expect(beat(data, 1, 1)).toBe(false)
  expect(beat(data, 1, 1.12)).toBe(true)
  expect(beat(data, 1, 1.15)).toBe(false)
  expect(beat(data, 1, 1.13)).toBe(false)
  expect(beat(data, 1, 2.2)).toBe(false)
  expect(beat(data, 1, 1.3)).toBe(false)
  expect(vocalWeight(data, 2, 2.5)).toBe(1)
})

it('accepts rounded wordless singing only in actual gaps without overlapping breaths', () => {
  const source = text + '[00:05.000]Again\n[00:06.000]\n'
  const parse = (vocalises: unknown, breaths: unknown = []) =>
    readArticulation(source + '[tonks-voice-v1:' + JSON.stringify({ rows: [], breaths, vocalises }) + ']', parseLRC(source))
  const solo = [3000, 4050, 'round']
  expect(parse([solo])?.vocalises).toEqual([{ time: 3, end: 4.05, texts: [], sustain: [3, 3, 4.05, 'round'] }])
  expect(parse([solo], [[3999, 4500]])).toBeUndefined()
  for (const cue of [[2900, 3200, 'oval'], [5000, 5100, 'open'], [3200, 3500, 'bad'], [3500, 5001, 'wide']])
    expect(parse([cue])).toBeUndefined()
  expect(parse([solo, solo])).toBeUndefined()
})
