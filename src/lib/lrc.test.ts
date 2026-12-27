import { expect, it } from 'vitest'
import { currentLyric, parseLRC } from './lrc'

it('folds empty timestamps into end-exclusive rests shared by every player', () => {
  const lines = parseLRC('[00:02.000]first\n[00:02.010]翻译\n[00:04.000]\n[00:05]next')
  expect(lines).toEqual([{ time: 2, texts: ['first', '翻译'], end: 4 }, { time: 5, texts: ['next'] }])
  expect(currentLyric(lines, 3.999)).toBe(lines[0])
  expect(currentLyric(lines, 4)).toBeNull()
  expect(currentLyric(lines, 5)).toBe(lines[1])
  expect(currentLyric(lines, 12)).toBeNull()
})

it('honors exact SRT timings across adjacent lines, short rests and the last long note', () => {
  const lines = parseLRC('\uFEFF[tonks-srt:1]\r\n[00:01.000]a\n[00:01.000]甲\n[00:01.020]b\n[00:01.041]\n[00:01.050]c\n[00:10.001]')
  expect(lines).toHaveLength(3)
  expect(currentLyric(lines, 1.019)?.texts).toEqual(['a', '甲'])
  expect(currentLyric(lines, 1.02)?.texts).toEqual(['b'])
  expect(currentLyric(lines, 1.041)).toBeNull()
  expect(currentLyric(lines, 10)?.texts).toEqual(['c'])
  expect(currentLyric(lines, 10.001)).toBeNull()
})

it('keeps old multi-tags, metadata, matching empty tags and large total minutes compatible', () => {
  const lines = parseLRC('[ar:x]\n[00:01.00]\n[00:01][02:10.123]x\n[120:00.000]y\n[120:01.000]')
  expect(lines).toHaveLength(3)
  expect(currentLyric(lines, 1)?.texts).toEqual(['x'])
  expect(currentLyric(lines, 130.125)?.texts).toEqual(['x'])
  expect(currentLyric(lines, 7200)?.texts).toEqual(['y'])
  expect(currentLyric(lines, 7201)).toBeNull()
})
