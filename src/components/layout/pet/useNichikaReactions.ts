import { watch } from 'vue'
import { delivery, readCue, type FaceChange, type Performance } from './nichikaExpression'
import { usePetReactions } from '@/composables/usePetReactions'
import { legacyReaction, reactionPicker } from '@/lib/petReactions'
import type { SpeechBubbleApi } from './useSpeechBubble'
import type { WelcomeActor } from '../welcome/actor'

// Use only expressions available on every outfit, including the default one.
export function reactionPose(src: string): Parameters<WelcomeActor['pose']> {
  const item = legacyReaction('nichika', src)
  if (item?.id === 'n_angry') return ['anger1', 'anger', 'rebellion1']
  if (item?.id === 'n_moved') return ['sad1', 'sad', 'sad']
  if (item?.id === 'n_flat' || item?.id === 'n_sweat') return delivery(item.id)
  if (item?.id === 'n_curious') return ['think2', 'wait']
  if (item?.id === 'n_startle') return ['surp1', 'surp']
  if (item?.scenes.some(scene => ['happy', 'greeting'].includes(scene))) return ['smile1', 'smile']
  if (item?.id === 'n_rest') return ['wait', 'wait']
  return ['think1', 'wait']
}

export function useNichikaReactions(bubble: SpeechBubbleApi, blocked: () => boolean,
  diaryOpen: () => boolean = () => false) {
  const reactions = usePetReactions('nichika', bubble)
  let localRevision = -1
  let diaryRevision = -1
  let cueRevision = -1
  let currentExpression: Performance | undefined
  let changes: FaceChange[] = []

  function scripted(text: string, raw: unknown, diary: boolean, prefixLength = 0) {
    if (bubble.visible.value || (diary ? !diaryOpen() : blocked())) return false
    const next = readCue(raw, text, prefixLength)
    const image = reactionPicker.reply('nichika', next?.sticker)
    if (!bubble.sayReply({
      text, image, reactionId: next?.sticker,
      onImageShown: image ? () => reactionPicker.mark(image) : undefined,
    }, diary, diary)) return false
    currentExpression = next?.expression
    changes = next?.turns ?? []
    cueRevision = bubble.revision.value
    if (diary) diaryRevision = cueRevision
    else localRevision = cueRevision
    return true
  }

  function turns() {
    return cueRevision === bubble.revision.value ? changes : []
  }

  function expression() {
    if (cueRevision !== bubble.revision.value || !currentExpression) return
    const last = bubble.mode.value === 'emoji' && changes.at(-1)
    return last ? [currentExpression[0], last.lip, last.face] as Performance : currentExpression
  }

  // A model reply might arrive after a menu opened. Keep its text readable,
  // but suppress the follow-up image. Short local reactions can yield entirely.
  watch([blocked, diaryOpen, bubble.revision], ([occupied, reading, revision]) => {
    if (!bubble.visible.value || bubble.isMusicMode()) return
    if (revision === diaryRevision) {
      if (!reading) bubble.hide()
      return
    }
    if (!occupied) return
    bubble.cancelPendingReaction()
    if (bubble.mode.value === 'emoji' || bubble.revision.value === localRevision) bubble.hide()
  })

  function canReply() {
    return !blocked() && !(bubble.visible.value && bubble.mode.value === 'status')
  }

  function reply(text: string, id: string, performance?: Performance, turns: FaceChange[] = []) {
    if (!canReply()) return false
    reactions.sayReply(text, id)
    currentExpression = performance
    changes = turns
    cueRevision = bubble.revision.value
    localRevision = cueRevision
    return true
  }

  function idle() {
    if (blocked() || bubble.visible.value) return
    // Reuse the existing 28 s idle check. Keep this rarer than a direct interaction.
    const image = reactionPicker.local('nichika', 'idle')
    if (!image) return
    bubble.sayReply({ text: '', image, onImageShown: () => reactionPicker.mark(image) }, false, true)
  }

  return {
    reply, canReply, idle, expression, turns,
    diary: (text: string, raw: unknown) => scripted(text, raw, true),
    review: (text: string, raw: unknown, prefixLength = 0) => scripted(text, raw, false, prefixLength),
  }
}
