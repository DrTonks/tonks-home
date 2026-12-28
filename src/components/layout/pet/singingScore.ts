import { MOUTH_FPS as fps } from '@/lib/performances'
import { LYRIC_HOLD_SECONDS } from '@/lib/lrc'
import { createPhraseSampler, phraseShape, type SingingShape } from './singingViseme'
import type { SingingLine } from './singingCues'

type Unit = { shape: SingingShape; seal: boolean }
export interface MouthCue { from: number; until: number; shape: SingingShape }

// Visual approximations only. Keep unknown syllables as time slots so they
// never borrow their neighbour's vowel. No dictionary download at playback.
const vowels: Partial<Record<SingingShape, string>> = {
  open: '啊呀他她它家下怕花话夏吧那大爱安岸暖欢断胆淡翻烦喃瞒端然珊酸算看单谈望光亮向上在台海感像假曼幻难浪沙化差啦待加乱杂码斑马山傻藏佳卡洒法晚霞想茫荒爸常让哪长敢盼暗搭讪完探泛张答案办惯慢黯放将该软板玩惮阑滥缠闪赶散喊当摊残烂攥赧带唤返万段灿来慌伤白',
  round: '我过错多说如哭住路步孤独雾初书出空中不谷处捕孵怒读诉仆触伏酷护无纵宠呼古辜部梦风懂同弄动用总从重痛声拥容聪',
  wide: '你里心音信忆起气息星晴听影夜界别面现片一林几停性情倾亲纷嬉喜第以形灵虚依犀彼命愈并匹记骑紧离已去惜意低立欺溺轻易应弃己绪习敏理余必极滴系及',
  oval: '火落莫捉阔波作做左坐所果躲破哦喔',
  soft: '北天觉个得真等谁月为被却没解线乐也者切何这接车舍些借给演念介野回对偏遗憾释厌奈分写眼雪',
}

function letterShape(c: string): SingingShape {
  for (const [shape, chars] of Object.entries(vowels)) if (chars.includes(c)) return shape as SingingShape
  return phraseShape(c)
}

const english: Record<string, SingingShape> = {
  the: 'neutral', to: 'round', do: 'round', into: 'round', of: 'neutral', and: 'neutral',
  i: 'open', "i'm": 'open', my: 'open', by: 'open', try: 'open', night: 'open',
  your: 'oval', for: 'oval', on: 'oval', all: 'oval', talk: 'oval', cause: 'oval',
  get: 'soft', there: 'soft', every: 'wide', away: 'soft', in: 'wide', it: 'wide',
}

function syllables(text: string) {
  const units: Unit[] = []
  const input = text.slice(0, 512).normalize('NFKC').toLowerCase().replace(/’/g, "'")
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96))
  const japanese = /[ぁ-ゖ]/.test(input)
  let latin = 0
  for (const [token] of input.matchAll(/[a-z]+(?:'[a-z]+)*|[ぁ-ゖ][ゃゅょぁぃぅぇぉ]?|\p{Script=Han}/gu)) {
    if (units.length >= 80) return
    if (/^[a-z]/.test(token)) {
      const groups = token.replace(/e(?:d|s)?$/, '').match(/[aeiouy]+/g) ?? ['']
      const end = Object.prototype.hasOwnProperty.call(english, token) ? english[token]!
        : /ing$/.test(token) ? 'wide' : phraseShape(token)
      if (units.length + groups.length > 80) return
      if (token === 'every') groups.splice(1, 1)
      for (const [i, part] of groups.entries()) {
        const guess = !i && /^talk/.test(token) ? 'oval'
          : /^[iuye]/.test(part) ? 'wide' : part.startsWith('o') ? 'oval' : 'neutral'
        const shape = i === groups.length - 1 ? end : guess
        units.push({ shape, seal: !i && /^[bmp]/.test(token) })
        latin++
      }
    } else if (!/^[んっ]$/.test(token)) {
      const shape = japanese ? phraseShape(token) : letterShape(token)
      units.push({ shape, seal: /^[不爸怕白波把比别被马没明梦慢每陪盼破まみむめもばびぶべぼぱぴぷぺぽ]/.test(token) })
    }
  }
  return { units, english: latin > units.length / 2 }
}

// Snap each predicted onset to a nearby energy valley. Cap the *preceding*
// syllables, leaving the final sustained vowel free to span several seconds.
function segment(frames: Uint8Array, from: number, until: number, text: string): MouthCue[] {
  const first = Math.max(0, Math.ceil(from * fps))
  const stop = Math.min(frames.length, Math.floor(until * fps))
  if (stop - first < 5) return []
  const parsed = syllables(text)
  if (!parsed?.units.length) return []
  const { units } = parsed
  let begin = first, end = stop
  while (begin < end && frames[begin]! < 40) begin++
  while (end > begin && frames[end - 1]! < 40) end--
  const length = end - begin
  if (length < 5) return []
  let loud = 0
  for (let i = begin; i < end; i++) if (frames[i]! >= 82) loud++
  if (loud < 3) return []
  const step = Math.min(length / units.length, parsed.english ? 10.5 : 8)
  if (step < 3 || (units.length === 1 && length > 3 * fps)) {
    const sample = createPhraseSampler(frames, from, until, text)
    for (let i = begin; i < end; i++) {
      const shape = sample(i / fps)
      if (shape !== 'neutral') {
        let j = i + 1
        while (j < end && sample(j / fps) === shape) j++
        return [{ from: i / fps, until: j / fps, shape }]
      }
    }
    return []
  }
  const anchors = [begin]
  for (let i = 1; i < units.length; i++) {
    const aim = begin + i * step
    const span = Math.min(6, step * .48)
    const lo = Math.max(anchors[i - 1]! + 3, Math.ceil(aim - span))
    const hi = Math.min(end - 3 * (units.length - i), Math.floor(aim + span))
    let best = lo, cost = Infinity
    for (let j = lo; j <= hi; j++) {
      const value = frames[j]! / 255 + .37 * ((j - aim) / span) ** 2
      if (value < cost) { cost = value; best = j }
    }
    anchors.push(best)
  }
  anchors.push(end)
  const cues: MouthCue[] = []
  for (const [i, unit] of units.entries()) {
    let a = anchors[i]!
    const b = anchors[i + 1]!
    if (unit.seal && b - a >= 5 && frames[a]! < 100) {
      cues.push({ from: a / fps, until: (a + 1) / fps, shape: 'closed' })
      a++
    }
    if (unit.shape !== 'neutral') cues.push({ from: a / fps, until: b / fps, shape: unit.shape })
  }
  return cues
}

export function singingScore(lines: SingingLine[], frames: Uint8Array) {
  return lines.map((row, i) => {
    const next = lines[i + 1]?.time ?? Infinity
    let end = Math.min(row.end ?? row.time + LYRIC_HOLD_SECONDS, next)
    // A neighbouring timestamp shortly after the normal timeout is useful for
    // held endings. Never bridge a marked rest, a duet boundary or a quiet gap.
    if (row.end == null && next > end && next - end < 2 && next * fps <= frames.length) {
      let quiet = 0, longest = 0
      for (let j = Math.floor((end - .5) * fps); j < next * fps; j++) {
        quiet = frames[j]! < 42 ? quiet + 1 : 0
        longest = Math.max(longest, quiet)
      }
      if (longest < 5) end = next
    }
    const cue = row.sustain
    const cues: MouthCue[] = cue && Math.max(row.time, cue[1]) < Math.min(end, cue[2])
      ? [{ from: Math.max(row.time, cue[1]), until: Math.min(end, cue[2]), shape: cue[3] }]
      : segment(frames, row.time, end, row.texts[0] ?? '')
    return { ...row, end, cues }
  })
}

export function shapeAt(cues: MouthCue[], time: number): SingingShape {
  for (const cue of cues) {
    if (cue.from > time) break
    if (time < cue.until) return cue.shape
  }
  return 'neutral'
}
