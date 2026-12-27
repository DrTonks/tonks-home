import type { WelcomeActor } from '../welcome/actor'
import { findReaction } from '@/lib/petReactions'

export type Performance = Parameters<WelcomeActor['pose']>
type Pose = Performance[0]

// A server may name a mood, never an animation, asset URL or duration.
const moods = {
  neutral: [['wait', 'wait'], ['wait2', 'wait']],
  happy: [['smile1', 'smile'], ['smile2', 'smile', 'excite']],
  surprised: [['surp1', 'surp'], ['surp2', 'surp', 'surp']],
  shy: [['shy1', 'shy', 'shy'], ['think2', 'shy', 'shy']],
  annoyed: [['think2', 'anger', 'rebellion1'], ['anger1', 'anger', 'anger2']],
  sad: [['wait3', 'sad', 'sad'], ['sad1', 'sad', 'sad']],
  curious: [['think1', 'wait'], ['think2', 'wait', 'serious']],
  wry: [['wait2', 'rebellion', 'rebellion1'], ['think2', 'rebellion', 'rebellion2']],
} satisfies Record<string, [Performance, Performance]>

type Mood = keyof typeof moods
const stickerMoods: Partial<Record<string, Mood>> = {
  n_idea: 'curious', n_curious: 'curious', n_startle: 'surprised', n_moved: 'sad',
  n_wave: 'happy', n_music: 'happy', n_star: 'happy', n_thanks: 'happy', n_ok: 'happy',
  n_cheer: 'happy', n_rest: 'neutral', n_angry: 'annoyed', n_flat: 'wry', n_sweat: 'shy',
}

export function readCue(value: unknown) {
  if (!value || typeof value !== 'object') return
  const { emotion, intensity, emoji_id } = value as Record<string, unknown>
  if (typeof emotion !== 'string' || !Object.prototype.hasOwnProperty.call(moods, emotion)) return
  if (intensity !== 1 && intensity !== 2) return
  return {
    expression: moods[emotion as Mood][intensity === 2 ? 1 : 0] as Performance,
    sticker: findReaction('nichika', emoji_id)?.id,
  }
}

// Keep local body choices (tap, outfit, idle) independent of the sticker cooldown.
export function delivery(id?: string, body?: Pose): Performance {
  if (body === 'shy1') return moods.shy[0]
  if (body === 'anger1') return moods.annoyed[1]
  if (body === 'sad1') return moods.sad[1]
  if (body === 'surp2') return moods.surprised[1]
  if (body === 'smile2') return moods.happy[1]
  const mood = id && findReaction('nichika', id) ? stickerMoods[id] : undefined
  if (mood) {
    const [, lip, face] = moods[mood][0] as Performance
    if (!body) return moods[mood][0]
    return [body, lip, face]
  }
  return [body ?? 'wait', 'wait']
}

// Reopen the eyes with a compatible brow / blush. Keep the body and mouth
// through both the quiet beat and a follow-up sticker.
export function restingExpression(expression: Performance): Performance {
  const [body, lip, face] = expression
  if (face === 'smile1') return [body, lip, 'wait']
  if (face === 'smile2') return [body, lip, 'excite']
  if (face === 'close2') return [body, lip, 'anger1']
  if (face === 'close3') return [body, lip, 'anger2']
  return expression
}

// A little anticipation, one quiet beat at a clause break, then keep the
// authored closed mouth through the reading pause. No per-frame polling.
export function speakLine(model: WelcomeActor, text: string, expression: Performance) {
  const timers: number[] = []
  function after(ms: number, speak: boolean) {
    timers.push(window.setTimeout(() => model.speaking(speak), ms))
  }
  const length = Array.from(text).length
  const end = Math.min(5550, 290 + length * 78)
  const split = Array.from(text).findIndex((char, i) =>
    i >= 2 && i <= length - 4 && '，。！？、…,.!?'.includes(char))
  model.cancelGlance?.()
  model.pose(...expression)
  after(expression[1] === 'anger' ? 260 : 120, true)
  if (split >= 0 && length > 8) {
    const at = 140 + Math.round((end - 210) * (split + 1) / length)
    if (at > 365 && end - at > 380) {
      after(at, false)
      after(at + 165, true)
    }
  }
  after(end, false)
  const rest = restingExpression(expression)
  if (rest !== expression) timers.push(window.setTimeout(() => model.pose(...rest), end + 490))
  return () => {
    timers.forEach(t => clearTimeout(t))
    model.speaking(false)
  }
}
