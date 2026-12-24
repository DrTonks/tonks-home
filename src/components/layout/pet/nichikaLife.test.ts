import { describe, expect, it } from 'vitest'
import { createRepertoire, dailyScenes } from './nichikaLife'
import lines from '@/data/nichika-lines.json'

describe('Nichika repertoire', () => {
  it('limits repeated taps and resets after a quiet period', () => {
    const { poke } = createRepertoire()
    expect([0, 200, 800, 1600, 2600, 3400, 13000].map(ms => poke(ms)?.scene))
      .toEqual(['poke',undefined,'again','again','annoyed',undefined,'poke'])
  })
  it('stops when the quiet pool runs dry and avoids repeats at deck boundaries', () => {
    const { draw } = createRepertoire()
    const seen = lines.quiet.map(() => draw(['quiet']))
    expect(new Set(seen).size).toBe(lines.quiet.length)
    expect(draw(['quiet'])).toBeUndefined()
    expect(draw(['quiet'], true)).not.toEqual(seen.at(-1))
  })
  it('respects the local clock and weekends', () => {
    expect(dailyScenes(new Date(2026,11,26,2))).toEqual(['night','practice','shop','quiet','weekend'])
    expect(dailyScenes(new Date(2026,11,25,9))).toEqual(['morning','practice','shop','quiet'])
  })
})
