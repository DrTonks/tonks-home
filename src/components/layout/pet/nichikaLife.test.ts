import { describe, expect, it } from 'vitest'
import { createRepertoire, dailyScenes } from './nichikaLife'
import { findReaction } from '@/lib/petReactions'
import lines from '@/data/nichika-lines.json'

describe('Nichika repertoire', () => {
  it('limits repeats without turning every fourth tap into an angry reply', () => {
    const { poke } = createRepertoire(() => 0)
    expect([0, 200, 650, 1300, 1950, 2600, 6099, 6100, 11300].map(ms => poke(ms)?.scene))
      .toEqual(['poke', undefined, 'startled', 'flustered', 'again', undefined, undefined, 'poke', 'startled'])
  })

  it('has both smiles and protests on the second and fourth taps, all with matching assets', () => {
    for (const n of [2, 4]) {
      const looks = new Set<string>()
      for (let seed = 0; seed < 100; seed++) {
        let step = 0
        const { poke } = createRepertoire(() => {
          step++
          if (step <= 2 * (n - 1)) return 0
          return step % 2 ? seed / 100 : (seed % 4) / 4
        })
        const hits = Array.from({ length: n }, (_, i) => poke(800 * i)!)
        const hit = hits[n - 1]!
        expect(lines[hit.scene]).toContain(hit.text)
        expect(findReaction('nichika', hit.sticker)).toBeDefined()
        // On a two-clause indulgent line the chosen smile is delayed until
        // the turn. The randomly drawn wording must not hide that look.
        if (hit.scene === 'indulgent' && hit.turns.length) {
          expect(hit.expression).toEqual(['anger1', 'anger', 'anger2'])
          const turn = hit.turns[0]!
          expect(turn.at).toBeGreaterThan(0)
          expect(turn.at).toBeLessThan(hit.text.length)
          looks.add([hit.expression[0], turn.lip, turn.face].join('/'))
        } else looks.add(hit.expression.join('/'))
      }
      expect([...looks]).toEqual(expect.arrayContaining([
        'anger1/smile/smile2', 'anger1/smile/excite', 'anger1/anger/close3', 'anger1/anger/anger2',
      ]))
    }
  })

  it('rotates the last two scenes and varies a returning gesture even with identical rolls', () => {
    const { poke } = createRepertoire(() => 0)
    const hits = Array.from({ length: 12 }, (_, i) => poke(i * 5300)!)
    for (const [i, hit] of hits.entries()) {
      const prior = hits.slice(0, i)
      expect(prior.slice(-2).map(h => h.scene)).not.toContain(hit.scene)
      const previous = prior.reverse().find(h => h.scene === hit.scene)
      if (previous) {
        expect(hit.expression).not.toEqual(previous.expression)
        expect(hit.text).not.toBe(previous.text)
      }
    }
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
