import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  driftBatch,
  driftDelay,
  driftSpeeds,
  preparePool,
  pickLine,
  readHistory,
  remember,
  type Candidate,
} from './drift'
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
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_: string, s: string) => {
        stored = s
      },
    })
    const recent = readHistory()
    remember(recent, draw(pool, 0), now)
    remember(recent, draw(pool, 0.77), now)
    const restored = readHistory(now)
    expect(restored).toHaveLength(2)
    expect(pickLine(pool, restored, active, now + 5000)?.source).toBe('recommendation')
    expect(pickLine(pool, restored, new Set(['歌名']), now + 5000)).toBeUndefined()
    expect(pickLine(pool, restored, active, now + 95000, () => 0)?.line).toBe('段评')
    const diaries = pool.filter((v) => v.day)
    expect(pickLine(diaries, restored, active, now + 95000, () => 0.99)?.line).toBe('第二句。')
  })
  it('opens with one diary and zero to two non-diary slots spaced 1–2 seconds apart', () => {
    expect(driftBatch(true, () => 0)).toEqual(['diary'])
    expect(driftBatch(true, () => 0.5)).toEqual(['diary', 'other'])
    expect(driftBatch(true, () => 0.99)).toEqual(['diary', 'other', 'other'])
    expect(driftBatch(false, () => 0.99)).toEqual(['any', 'any'])
    for (const roll of [0, 0.5, 0.999]) {
      const random = () => roll
      expect(driftDelay(true, true, random)).toBeCloseTo(1000 + roll * 1000)
      expect(driftDelay(false, true, random)).toBeCloseTo(2000 + roll * 1000)
      expect(driftDelay(true, false, random)).toBeCloseTo(7000 + roll * 3000)
      expect(driftDelay(false, false, random)).toBeCloseTo(7000 + roll * 3000)
      expect(pickLine(pool, [], active, now, random, 'diary')?.source).toBe('diary')
      expect(pickLine(pool, [], active, now, random, 'other')?.source).not.toBe('diary')
    }
  })
  it('varies speeds within each batch even when the same random value repeats', () => {
    for (const roll of [0, 0.5, 0.999]) {
      const speeds = driftSpeeds(3, () => roll).sort((a, b) => a - b)
      expect(speeds[0]).toBeGreaterThanOrEqual(86)
      expect(speeds[2]).toBeLessThanOrEqual(156)
      expect(speeds[1]! - speeds[0]!).toBeGreaterThanOrEqual(14)
      expect(speeds[2]! - speeds[1]!).toBeGreaterThanOrEqual(14)
    }
  })
  it('rotates diary sentences on quick reloads, skipping a depleted slot', () => {
    vi.stubGlobal('localStorage', undefined)
    const recent = readHistory(now)
    const diary = () => pickLine(pool, recent, active, now, () => 0, 'diary')
    for (const line of ['第一句。', '第二句。', '第三句。']) {
      const item = diary()!
      expect(item.line).toBe(line)
      remember(recent, item, now)
    }
    expect(diary()).toBeUndefined()
    expect(pickLine(pool, recent, active, now, () => 0, 'other')?.source).toBe('article')
  })
  it('keeps played lines beyond 30 entries until midnight in China even without storage', () => {
    vi.stubGlobal('localStorage', undefined)
    const recent = readHistory(now)
    const entry = draw(pool, 0)
    remember(recent, entry, now)
    for (let n = 1; n <= 60; n++) remember(recent, { ...entry, line: String(n) }, now + n)
    const midnight = Date.parse('2026-12-19T16:00:00Z')
    const sameDay = readHistory(midnight - 1, recent)
    expect(sameDay).toHaveLength(61)
    expect(pickLine(pool.slice(0, 1), sameDay, active, midnight - 1)).toBeUndefined()
    expect(readHistory(midnight, recent)).toEqual([])
    expect(pickLine(pool.slice(0, 1), readHistory(midnight, recent), active, midnight)?.line).toBe(
      '文章',
    )
  })
  it('merges another tab’s plays without dropping the in-memory history', () => {
    let stored = 'invalid json'
    vi.stubGlobal('localStorage', {
      getItem: () => stored,
      setItem: (_: string, value: string) => {
        stored = value
      },
    })
    const first = readHistory(now)
    const second = readHistory(now)
    remember(first, draw(pool, 0), now)
    remember(second, draw(pool, 0.77), now + 1)
    expect(readHistory(now + 2, first).map((item) => item.line)).toEqual(['文章', '第三句。'])
    expect(readHistory(now + 86400_000, first)).toEqual([])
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
