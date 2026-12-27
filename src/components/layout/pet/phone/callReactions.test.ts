import { expect, it } from 'vitest'
import { ListeningRhythm } from './callReactions'

function simulate(levels: number[], step = 40) {
  const rhythm = new ListeningRhythm()
  rhythm.begin(0)
  return levels.map((value, index) => {
    const frame = new Int16Array(640).fill(value)
    return rhythm.frame(frame.buffer, (index + 1) * step)
  }).filter(Boolean)
}

const quiet = Array(5).fill(0)
const speech = Array.from({ length: 50 }, (_, i) => i % 2 ? 1200 : 2400)

it('detects one pause per phrase with a softer or regular ending', () => {
  expect(simulate([...speech, ...quiet, ...speech, ...quiet])).toEqual(['pause'])
  expect(simulate([...speech, ...Array(8).fill(600), ...quiet])).toEqual(['soften'])
  expect(simulate([...speech, ...quiet.slice(0, 3)])).toEqual([])
  expect(simulate([...speech, ...quiet], 10)).toEqual([])
})

it('ignores short, faint, steady or impulsive sounds and interrupted frame streams', () => {
  for (const input of [
    speech.slice(0, 20),
    [...Array(20).fill(0), ...speech.slice(0, 30)],
    [...speech.slice(0, 18), ...Array(13).fill(0), ...speech.slice(31)],
    speech.map(v => v / 10),
    Array(50).fill(800),
    speech.map((v, i) => i % 7 === 0 ? v : 0),
    [...Array(48).fill(800), 3000, 600],
  ]) expect(simulate([...input, ...quiet])).toEqual([])
  expect(simulate(speech, 450)).toEqual(['reset'])
})
