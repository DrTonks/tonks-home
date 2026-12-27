import { expect, it } from 'vitest'
import { currentLyric, parseLRC } from '@/lib/lrc'
import { mobileLyricIndex } from './mobileLyricIndex'

it('keeps the score visible at both ends and advances only on actual starts', () => {
  const lines = parseLRC('[tonks-srt:1]\n[00:02]first\n[00:02]首句\n[00:03]\n[00:03.020]next\n[00:06]\n[00:35]last\n[00:37]')
  expect([0, 2, 3, 3.019, 3.02, 6, 34.99, 35, 37, 90].map(t => mobileLyricIndex(lines, t)))
    .toEqual([0, 0, 0, 0, 1, 1, 1, 2, 2, 2])
  expect(lines[mobileLyricIndex(lines, 0)].texts).toEqual(['first', '首句'])
  for (const rest of [0, 3, 6, 34.99, 37, 90]) expect(currentLyric(lines, rest)).toBeNull()
})

it('handles repeated lines, long instrumental gaps, reverse seeks and replay', () => {
  const lines = parseLRC('[00:02][01:10]again\n[00:22]middle')
  expect([40, 75, 21, 22, 70, 0].map(t => mobileLyricIndex(lines, t))).toEqual([1, 2, 0, 1, 2, 0])
  expect(currentLyric(lines, 40)).toBeNull()
})

it('skips instrumental scores and keeps a single-line score stable', () => {
  expect(mobileLyricIndex(parseLRC('[ar:artist]\n[00:01]'), 0)).toBe(-1)
  const lines = parseLRC('[00:10]solo')
  expect([0, 10, 60].map(t => mobileLyricIndex(lines, t))).toEqual([0, 0, 0])
})
