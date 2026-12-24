import { watch } from 'vue'
import { usePetReactions } from '@/composables/usePetReactions'
import { legacyReaction, reactionPicker } from '@/lib/petReactions'
import type { SpeechBubbleApi } from './useSpeechBubble'
import type { WelcomeActor } from '../welcome/actor'

// Use only expressions available on every outfit, including the default one.
export function reactionPose(src: string): Parameters<WelcomeActor['pose']> {
  const item = legacyReaction('nichika', src)
  if (item?.id === 'n_angry') return ['anger1', 'wait']
  if (item?.id === 'n_moved') return ['sad1', 'wait']
  if (item?.id === 'n_curious') return ['think2', 'wait']
  if (item?.id === 'n_startle') return ['surp1', 'surp']
  if (item?.scenes.some(scene => ['happy', 'greeting'].includes(scene))) return ['smile1', 'smile']
  if (item?.id === 'n_rest') return ['wait', 'wait']
  return ['think1', 'wait']
}

export function useNichikaReactions(bubble: SpeechBubbleApi, blocked: () => boolean) {
  const reactions = usePetReactions('nichika', bubble)
  let localRevision = -1

  // A model reply might arrive after a menu opened. Keep its text readable,
  // but suppress the follow-up image. Short local reactions can yield entirely.
  watch([blocked, bubble.revision], ([occupied]) => {
    if (!occupied || !bubble.visible.value || bubble.isMusicMode()) return
    bubble.cancelPendingReaction()
    if (bubble.mode.value === 'emoji' || bubble.revision.value === localRevision) bubble.hide()
  })

  function reply(text: string, id: string) {
    if (blocked() || (bubble.visible.value && bubble.mode.value === 'status')) return false
    reactions.sayReply(text, id)
    localRevision = bubble.revision.value
    return true
  }

  function idle() {
    if (blocked() || bubble.visible.value) return
    // Reuse the existing 28 s idle check. Keep this rarer than a direct interaction.
    const image = reactionPicker.local('nichika', 'idle')
    if (!image) return
    bubble.sayReply({ text: '', image, onImageShown: () => reactionPicker.mark(image) }, false, true)
  }

  return { reply, idle }
}
