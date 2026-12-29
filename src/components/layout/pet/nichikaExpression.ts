import { watch, type Ref } from 'vue'
import type { VoiceBeat } from './nichikaActing'
import type { WelcomeActor, Face, Lip } from '../welcome/actor'
import { clauseEnd, type SpeechBubbleApi } from './useSpeechBubble'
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

export type FaceChange = { at: number; lip: Lip; face?: Face }
const countChars = (text: string) => Array.from(text).length

function mood(value: unknown) {
  if (!value || typeof value !== 'object') return
  const { emotion, intensity } = value as Record<string, unknown>
  if (typeof emotion !== 'string' || !Object.prototype.hasOwnProperty.call(moods, emotion)) return
  if (intensity !== 1 && intensity !== 2) return
  return { emotion, expression: moods[emotion as Mood][intensity === 2 ? 1 : 0] as Performance }
}

// Anchors refer only to the generated review, not the local recommendation title.
// The protocol counts Unicode code points. The writer reports JS string offsets.
export function readCue(value: unknown, text = '', prefixLength = 0) {
  const start = mood(value)
  if (!start) return
  const { changes, emoji_id } = value as Record<string, unknown>
  const turns: FaceChange[] = []
  const line = text.slice(prefixLength)
  if (Array.isArray(changes) && changes.length <= 2) {
    const limit = countChars(line) < 24 ? 1 : 2
    let last = 0, prior = start.emotion
    for (const change of changes) {
      const next = mood(change)
      if (!next || next.emotion === prior) continue
      const { after } = change
      if (typeof after !== 'string' || after !== after.trim() || countChars(after) < 2 ||
        countChars(after) > 24 || !/[\p{L}\p{N}]/u.test(after) || !clauseEnd.test(after.at(-1)!)) continue
      const from = line.indexOf(after)
      const end = from + after.length
      if (from < last || line.lastIndexOf(after) !== from || clauseEnd.test(line[end] ?? '') ||
        countChars(line.slice(last, end)) < 6 || countChars(line.slice(end)) < 6) continue
      const [, lip, face] = next.expression
      turns.push({ at: prefixLength + end, lip, face })
      last = end
      prior = next.emotion
      if (turns.length === limit) break
    }
  }
  return { expression: start.expression, sticker: findReaction('nichika', emoji_id)?.id, turns }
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

// Only change lips and facial tracks mid-sentence. No new gesture is queued
// while sleeves are raising, lowering or a phone call is taking over.
export function speakLine(model: WelcomeActor, cursor: SpeechBubbleApi['cursor'],
  initial: Performance, turns: FaceChange[], beat?: Ref<VoiceBeat | undefined>) {
  let restTimer: ReturnType<typeof setTimeout> | undefined
  let tailTimer: ReturnType<typeof setTimeout> | undefined
  let active: FaceChange | VoiceBeat | undefined
  let started = false
  let open = false
  model.cancelGlance?.()
  const stop = watch([cursor, () => beat?.value], ([progress, timed]) => {
    const { end } = progress
    const talking = !timed && progress.talking
    const done = !timed && progress.done
    let turn: FaceChange | VoiceBeat | undefined = timed
    if (!timed) {
      for (const item of turns) if (item.at <= end) turn = item
    }
    if (started && turn === active && open === talking && !done) return
    clearTimeout(restTimer)
    clearTimeout(tailTimer)
    const expression: Performance = turn ? [initial[0], turn.lip, turn.face] : initial
    if (!started) model.pose(...expression)
    else if (turn !== active) model.expression(expression[1], expression[2])
    started = true
    if (open !== talking || active !== turn) model.speaking(talking)
    active = turn
    open = talking
    if (!done) return
    if (talking) tailTimer = setTimeout(() => model.speaking(false), 105)
    const rest = restingExpression(expression)
    if (rest !== expression) restTimer = setTimeout(() => model.expression(rest[1], rest[2]), 490)
  }, { immediate: true })
  return () => {
    stop()
    clearTimeout(restTimer)
    clearTimeout(tailTimer)
    model.speaking(false)
  }
}
