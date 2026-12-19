import type { Recommendation } from '@/api/recommendations'

const day = 86_400_000
export function recommendationLine(
  item: Pick<Recommendation, 'user_name' | 'content' | 'created_at'>,
  now: number,
) {
  const time = Date.parse(item.created_at)
  if (!Number.isFinite(time) || time > now || !item.content?.trim()) return
  const date = new Date(time + 8 * 3600_000)
  const year = date.getUTCFullYear()
  const prefix = year === new Date(now + 8 * 3600_000).getUTCFullYear() ? '' : year + '年'
  const label = prefix + (date.getUTCMonth() + 1) + '月' + date.getUTCDate() + '日'
  const name = !item.user_name || item.user_name === 'unknown' ? '匿名访客' : item.user_name
  const chars = Array.from(item.content.trim().replace(/\s+/g, ' '))
  return {
    name: Array.from(name).slice(0, 9).join(''),
    line: chars.slice(0, 22).join('') + (chars.length > 22 ? '…' : ''),
    label,
    weight: 2 ** ((time - now) / (7 * day)),
    avatar: '',
    link: '',
  }
}
