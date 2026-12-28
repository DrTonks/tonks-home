import { expect, it } from 'vitest'
import { singingScore, shapeAt } from './singingScore'

it('snaps a lip seal to a measured dip and holds the vowel until the marked rest', () => {
  const frames = new Uint8Array(180).fill(190)
  frames[41] = 56
  const [row] = singingScore([{ time: 0, end: 6, texts: ['Talking to the moon', '第二行不参与'] }], frames)
  const cues = row!.cues
  expect(shapeAt(cues, .1)).toBe('oval')
  expect(shapeAt(cues, .58)).toBe('wide')
  expect(shapeAt(cues, 41 / 24)).toBe('closed')
  expect(shapeAt(cues, 2)).toBe('round')
  expect(shapeAt(cues, 5.99)).toBe('round')
  expect(shapeAt(cues, 6)).toBe('neutral')
})

it('recalculates the same lyric against a different recording without mutating either', () => {
  const lines = [{ time: 0, texts: ['你我'] }]
  const late = new Uint8Array(48).fill(192, 24)
  const early = new Uint8Array(48).fill(192, 0, 24)
  const [a] = singingScore(lines, late)
  const [b] = singingScore(lines, early)
  expect(shapeAt(a!.cues, .2)).toBe('neutral')
  expect(shapeAt(a!.cues, 1.2)).toBe('wide')
  expect(shapeAt(b!.cues, .2)).toBe('wide')
  expect(shapeAt(b!.cues, 1.2)).toBe('neutral')
  expect(lines[0]).not.toHaveProperty('end')
})

it('keeps gaps, dense or invalid input and wordless passages safe', () => {
  const frames = new Uint8Array(240).fill(195)
  const rows = [{ time: 0, texts: ['あ'] }, { time: 8, texts: ['う'] }]
  expect(singingScore(rows, frames)[0]!.end).toBe(8)
  frames.fill(0, 170, 181)
  expect(singingScore(rows, frames)[0]!.end).toBe(7)
  expect(singingScore(rows, new Uint8Array())[0]!.cues).toEqual([])
  expect(singingScore([], frames)).toEqual([])
  // A normal English word can also be a property on Object.prototype.
  const word = singingScore([{ time: 0, texts: ['constructor'] }], frames)[0]!
  expect(shapeAt(word.cues, .1)).toBe('oval')
  expect(shapeAt(word.cues, 1.5)).toBe('neutral')
  for (const text of ['啊'.repeat(120), '123', '']) {
    expect(singingScore([{ time: 0, texts: [text] }], frames)[0]!.cues).toEqual([])
  }
})
