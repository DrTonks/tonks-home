import { it, expect } from 'vitest'
import { createAccentTracker, readArticulation, vocalWeight } from './articulation'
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
