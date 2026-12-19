import type { RecommendationCategory } from '@/api/recommendations'
import { recommendationLine } from './driftRecommendation'

const shares = { article: 25, paragraph: 25, message: 15, diary: 20, recommendation: 15 }
type Source = keyof typeof shares
type Excerpt = {
  category?: RecommendationCategory
  page: string
  text: string
  day?: string
  sentences?: string[]
  id?: number
  nickname?: string
  article?: string
  slug?: string
  created_at?: string
}
export type Candidate = {
  category?: RecommendationCategory
  source: Source
  name: string
  avatar: string
  link: string
  label: string
  day?: string
  choices: string[]
  weight: number
}

function clean(text: string) {
  const chars = Array.from(
    text
      .replace(/!\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|:[a-zA-Z][\w-]*(?::[\w-]+)?:/g, '')
      .replace(/[*~\x60_#]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
  return chars.slice(0, 24).join('') + (chars.length > 24 ? '…' : '')
}

function format(
  { page, text, day, sentences, id, nickname, article, slug, created_at, category }: Excerpt,
  now: number,
): Candidate | undefined {
  if (typeof text !== 'string') return
  if (page === 'recommendation') {
    const v = recommendationLine(
      { content: text, created_at: created_at ?? '', user_name: nickname || 'unknown' },
      now,
    )
    if (v)
      return {
        source: 'recommendation',
        category,
        name: v.name,
        link: '',
        avatar: '',
        weight: v.weight,
        label: v.label,
        choices: [v.line],
      }
    return
  }
  const stamp = Date.parse(day ? day + 'T00:00:00+08:00' : (created_at ?? ''))
  const age = Number.isFinite(stamp) ? Math.max(0, now - stamp) / 86400000 : 0
  // Keep older public comments in rotation even after a burst of new ones.
  const weight = 0.25 + 0.75 * 2 ** (-age / 45)
  if (page === 'diary' && day && /^\d{4}-\d\d-\d\d$/.test(day) && stamp <= now) {
    const choices = [
      ...new Set((sentences?.length ? sentences : [text]).map(clean).filter(Boolean)),
    ]
    if (choices.length)
      return {
        source: 'diary',
        day,
        name: 'DrTonks',
        choices,
        weight,
        label: day.slice(5).replace('-', '.') + ' 日记',
        avatar: '/assets/avatar.jpg',
        link: '',
      }
    return
  }
  const line = clean(text)
  if (!line || !id || !Number.isSafeInteger(id) || !nickname) return
  const common = { name: Array.from(nickname).slice(0, 9).join(''), weight, choices: [line] }
  const blog = 'https://blog.tonks.top/'
  if (page === 'friends' || page === 'about')
    return {
      ...common,
      source: 'message',
      label: page === 'friends' ? '友链' : '关于本站',
      avatar: '/api/blog/community/avatar/' + id,
      link: blog + page + '/#comments-title-' + page,
    }
  if (
    (page !== 'paragraph' && page !== 'article') ||
    !slug ||
    !article ||
    !/^[\w-]+$/.test(article)
  )
    return
  return {
    ...common,
    source: page,
    label: page === 'paragraph' ? '文章段评' : '文章评论',
    avatar: '/api/blog/community/articles/' + article + '/avatar/' + id,
    link:
      blog +
      'posts/' +
      slug.split('/').filter(Boolean).map(encodeURIComponent).join('/') +
      '/#article-comments',
  }
}
export function preparePool(items: Excerpt[], now = Date.now()) {
  return items.map((item) => format(item, now)).filter((v): v is Candidate => !!v)
}

const key = 'home:drift:daily:v2'
// The feed currently contains at most 400 excerpts. Keep some room for new arrivals.
const historyLimit = 512
type Played = { line: string; name: string; day?: string; at: number; source: Source }
function siteDay(at: number) {
  return Math.floor((at + 8 * 3600_000) / 86400_000)
}

export function readHistory(now = Date.now(), memory: Played[] = []): Played[] {
  // Merge before each draw so other tabs count and failed storage writes still work.
  const today = siteDay(now)
  const byLine = new Map<string, Played>()
  for (const row of memory) if (siteDay(row.at) === today) byLine.set(row.line, row)
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(rows)) {
      for (const row of rows.slice(-historyLimit)) {
        if (typeof row?.line === 'string' && Number.isFinite(row.at) && siteDay(row.at) === today)
          byLine.set(row.line, row)
      }
    }
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  return [...byLine.values()].sort((a, b) => a.at - b.at).slice(-historyLimit)
}

export function remember(
  recent: Played[],
  { line, name, day, source }: Omit<Played, 'at'>,
  now = Date.now(),
) {
  recent.push({ line, name, day, source, at: now })
  if (recent.length > historyLimit) recent.shift()
  try {
    localStorage.setItem(key, JSON.stringify(recent))
  } catch {
    /* Keep the in-memory history. */
  }
}

export type DriftSlot = 'diary' | 'other' | 'any'
export function driftBatch(opening: boolean, random = Math.random): DriftSlot[] {
  const extra = Math.floor(random() * (opening ? 3 : 2))
  return opening
    ? ['diary', ...Array<DriftSlot>(extra).fill('other')]
    : Array<DriftSlot>(1 + extra).fill('any')
}

// Draw distinct speed ranges per batch, independent of lane or content type.
export function driftSpeeds(count: number, random = Math.random) {
  const bands = [86, 114, 142]
  return Array.from({ length: count }, () => {
    const [base] = bands.splice(Math.floor(random() * bands.length), 1)
    return base! + random() * 14
  })
}

export function driftDelay(opening: boolean, more: boolean, random = Math.random) {
  if (!more) return 7000 + random() * 3000
  return (opening ? 1000 : 2000) + random() * 1000
}

function weighted<T extends { weight: number }>(items: T[], random: () => number) {
  let point = random() * items.reduce((sum, item) => sum + item.weight, 0)
  return items.find((item) => (point -= item.weight) < 0)
}

export function pickLine(
  pool: Candidate[],
  recent: Played[],
  active: ReadonlySet<string>,
  now = Date.now(),
  random = Math.random,
  slot: DriftSlot = 'any',
): (Candidate & { line: string }) | undefined {
  const blocked = new Set(recent.map((r) => r.line))
  const authors = new Set(recent.filter((r) => !r.day && now - r.at < 30000).map((r) => r.name))
  const pages = new Set(recent.filter((r) => r.day && now - r.at < 90000).map((r) => r.day))
  const last = recent.at(-1)
  const groups = new Map<Source, Candidate[]>()
  const recentlyUsedPages: Candidate[] = []
  for (const item of pool) {
    if (slot === 'diary' && item.source !== 'diary') continue
    if (slot === 'other' && item.source === 'diary') continue
    if (!item.day && authors.has(item.name)) continue
    if (item.source === 'recommendation' && last?.source === item.source && now - last.at < 20000)
      continue
    if (!item.choices.some((line) => !blocked.has(line) && !active.has(line))) continue
    if (item.day && pages.has(item.day)) {
      if (slot === 'diary') recentlyUsedPages.push(item)
      continue
    }
    const group = groups.get(item.source) ?? []
    group.push(item)
    groups.set(item.source, group)
  }
  // A quick reload may have just used the only diary page. Still require a new sentence.
  if (!groups.size && recentlyUsedPages.length) groups.set('diary', recentlyUsedPages)
  // Draw a source first, then a page, then a sentence. Length never buys extra tickets.
  const buckets = Array.from(groups, ([source, items]) => ({ items, weight: shares[source] }))
  const group = weighted(buckets, random)
  if (!group) return
  const item = weighted(group.items, random)
  if (!item) return
  const lines = item.choices.filter((line) => !blocked.has(line) && !active.has(line))
  return { ...item, line: lines[Math.floor(random() * lines.length)]! }
}
