import { MOUTH_FPS, sampleMouth } from '@/lib/lip-sync'

export type SingingShape = 'round' | 'wide' | 'open' | 'neutral' | 'oval' | 'soft' | 'closed'

// A conservative hint from the original lyric, not phoneme recognition.
// Unknown words and ambiguous readings keep the normal singing expression.
export function phraseShape(text: string): SingingShape {
  const tail = text.normalize('NFKC').trimEnd().toLowerCase()
    .replace(/[\p{P}\s~ー♪♫]+$/gu, '')
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/([ぁ-ゖ])ー*ん$/, '$1')
  if (/\b(?:moon|you|blue|true|too|two|through|who|soon|room|fool|knew|new|go|no|so|home|show)$/.test(tail) ||
      /[ぅうくぐすずつづぬふぶぷむゅゆるゔぉおこごそぞとどのほぼぽもょよろを呜哦喔我过错多说如哭住路步孤独雾初书出空中]$/.test(tail))
    return 'round'
  if (/\b(?:me|we|he|she|be|see|free|feel|need|dream|green|please|deep|sleep)$/.test(tail) ||
      /[ぃいきぎしじちぢにひびぴみりぇえけげせぜてでねへべぺめれ你里心音信忆起气息星晴听影夜界别面现片]$/.test(tail))
    return 'wide'
  if (/\b(?:ah|ha|la|far|star|stars|heart|car|dark|are)$/.test(tail) ||
      /[ぁあかがさざただなはばぱまゃやらわ啊呀他她它家下怕花话夏吧那大爱安岸暖欢断胆淡翻烦喃瞒端然珊酸算看单谈望光亮]$/.test(tail))
    return 'open'
  return 'neutral'
}

const neutral = (): SingingShape => 'neutral'

// Inspect the existing envelope once per line. A single 42 ms valley can be
// noise, but a separate short syllable must not transfer its vowel backwards.
export function createPhraseSampler(
  frames: Uint8Array, start: number, end: number, text: string,
): (time: number) => SingingShape {
  const shape = phraseShape(text)
  if (shape === 'neutral' || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return neutral
  const first = Math.max(0, Math.ceil(start * MOUTH_FPS))
  const limit = Math.min(frames.length, Math.floor(end * MOUTH_FPS))
  let onset = -1, last = -1, peak = 0
  for (let i = limit - 1; i >= first; i--) {
    const level = sampleMouth(frames, i / MOUTH_FPS)
    if (level >= Math.max(.16, peak * .4)) {
      if (last < 0) last = i
      onset = i
      peak = Math.max(peak, level)
    } else if (last >= 0 && onset - i >= 2) {
      if (last - onset >= 2) break
      // Ignore one- or two-frame spikes after the phrase.
      last = -1
      peak = 0
    }
  }
  if (last < 0 || last - onset < 6 || peak < .32) return neutral
  const until = (last + 1) / MOUTH_FPS
  // Even a continuous loud mix is not evidence of one long vowel.
  const from = Math.max(onset / MOUTH_FPS, until - 1.25, (first / MOUTH_FPS + until) / 2)
  if (until - from < .24) return neutral
  return time => time >= from && time < until ? shape : 'neutral'
}
