import { afterEach, describe, it, expect, vi } from 'vitest'
import { preparePool, pickLine, readHistory, remember, type Candidate } from './drift'
const created_at = '2026-12-18T16:30:00Z'
const now = Date.parse(created_at)
const base = { created_at, nickname: '甲', article: 'a_1', slug: 'demo/post', id: 1 }
const items = [
  { ...base, page: 'article', text: '文章' },
  { ...base, page: 'paragraph', text: '段评' },
  { ...base, page: 'about', text: '留言' },
  {
    page: 'diary',
    day: '2026-12-18',
    text: '第一句。',
    sentences: ['第一句。', '第二句。', '第三句。'],
  },
  { page: 'recommendation', nickname: '乙', created_at, text: '歌名' },
]
const pool = preparePool(items, now)
const active = new Set<string>()
const draw = (p: Candidate[], roll: number) => pickLine(p, [], active, now, () => roll)!
afterEach(() => vi.unstubAllGlobals())
describe('home drift', () => {
  it('samples by source regardless of item count or number of sentences', () => {
    const mixed = [...pool, ...Array(80).fill(pool[0])]
    const samples = Array.from({ length: 100 }, (_, i) => draw(mixed, (i + 0.5) / 100).source)
    expect(pool.map((v) => samples.filter((s) => s === v.source).length)).toEqual([
      25, 25, 15, 20, 15,
    ])
    expect(draw(pool, 0.79).line).toBe('第三句。')
    expect(draw(pool, 0.99).label).toBe('12月19日')
    expect(draw(pool, 0).link).toContain('/posts/demo/post/')
  })
  it('avoids repeated text, authors, days and occupied lines, including after reload', () => {
    let stored = ''
    vi.stubGlobal('sessionStorage', {
      getItem: () => stored,
      setItem: (_: string, s: string) => {
        stored = s
      },
    })
    const recent = readHistory()
    remember(recent, draw(pool, 0), now)
    remember(recent, draw(pool, 0.77), now)
    const restored = readHistory()
    expect(restored).toHaveLength(2)
    expect(pickLine(pool, restored, active, now + 5000)?.source).toBe('recommendation')
    expect(pickLine(pool, restored, new Set(['歌名']), now + 5000)).toBeUndefined()
    expect(pickLine(pool, restored, active, now + 95000, () => 0)?.line).toBe('段评')
    const diaries = pool.filter((v) => v.day)
    expect(pickLine(diaries, restored, active, now + 95000, () => 0.99)?.line).toBe('第二句。')
  })
  it('skips tiny exhausted pools and keeps only the latest 30 plays without storage', () => {
    vi.stubGlobal('sessionStorage', undefined)
    const recent = readHistory()
    const entry = draw(pool, 0)
    remember(recent, entry, now)
    expect(pickLine(pool.slice(0, 1), recent, active, now + 119999)).toBeUndefined()
    expect(pickLine(pool.slice(0, 1), recent, active, now + 120000)?.line).toBe('文章')
    for (let n = 1; n <= 30; n++) remember(recent, { ...entry, line: String(n) }, now + n)
    expect(recent).toHaveLength(30)
    expect(recent[0]?.line).toBe('1')
  })
  it('uses category links and strips actual two-part emoji tokens', () => {
    const entries = preparePool(
      [
        { ...base, page: 'recommendation', category: 'music', text: '一首歌' },
        { ...base, page: 'article', text: ':laopu:happy-1: :unicode:2:' },
        { ...base, page: 'article', text: '看这里:laopu:happy-1:' },
      ],
      now,
    )
    expect(entries).toHaveLength(2)
    expect(entries[0]?.category).toBe('music')
    expect(entries[1]?.choices).toEqual(['看这里'])
  })
  it('preserves spacing for recommendations and ignores unknown or future items', () => {
    const recent = readHistory()
    remember(recent, draw(pool, 0.99), now)
    const another = preparePool([{ ...base, page: 'recommendation', text: '电影' }], now)
    expect(pickLine(another, recent, active, now + 5000)).toBeUndefined()
    expect(
      preparePool(
        [
          { ...base, page: 'hidden', text: 'x' },
          { page: 'diary', text: 'x', day: '2999-01-01' },
        ],
        now,
      ),
    ).toEqual([])
  })
})
