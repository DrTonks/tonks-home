import { ref, watch } from 'vue'
import type { SpeechBubbleApi } from './useSpeechBubble'

type Library = {
  readonly firstAlternateTitle: string | undefined
  readonly nichikaSource: string | null
  readonly isPlaying: boolean
}

// Once per page, including pet switches. No persistent listening history.
const introduced = new WeakSet<Library>()

export function useRecordInvitation({ music, bubble, panel, busy }: {
  music: Library
  bubble: Pick<SpeechBubbleApi, 'visible' | 'revision' | 'say' | 'hide'>
  panel: () => HTMLElement | null
  busy: () => boolean
}) {
  watch(() => music.isPlaying && music.nichikaSource === 'alternate', heard => {
    if (heard) introduced.add(music)
  }, { immediate: true })

  // Keep this bubble above her head through its fade so it never jumps onto a track.
  const inviting = ref(false)
  let own: number | undefined
  watch(bubble.revision, revision => {
    if (bubble.visible.value) inviting.value = revision === own
  })

  const blocked = () => music.isPlaying || music.nichikaSource === 'alternate' || busy()
  watch(panel, (room, _, cleanup) => {
    if (!room || room.dataset.petPanel !== 'records' || introduced.has(music) ||
        blocked() || bubble.visible.value || document.hidden || !document.hasFocus()) return

    const open = () => room.isConnected && room.dataset.petPanel === 'records' && room.dataset.state !== 'closed'
    const before = bubble.revision.value
    // Let the shared turntable arrive first. Never queue behind music or a conversation.
    const timer = window.setTimeout(() => {
      const title = music.firstAlternateTitle
      if (!title || !open() || blocked() || document.hidden || !document.hasFocus() ||
          bubble.visible.value || before !== bubble.revision.value) return
      if (bubble.say(`《${title}》……我也唱了一版。要听听看吗？`, false, true)) {
        own = bubble.revision.value
        introduced.add(music)
      }
    }, 1500)

    function cancel() {
      clearTimeout(timer)
      if (own !== undefined && own === bubble.revision.value) bubble.hide()
    }
    // The dialog remains mounted during its return trip. Stop on the start of it.
    const observer = new MutationObserver(() => { if (!open()) cancel() })
    observer.observe(room, { attributeFilter: ['data-pet-panel', 'data-state'] })
    const stop = watch(blocked, cancel, { once: true })
    const stopTitle = watch(() => music.firstAlternateTitle, () => {
      if (own !== undefined) cancel()
    })
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    room.addEventListener('input', cancel)
    cleanup(() => {
      cancel()
      stop()
      stopTitle()
      observer.disconnect()
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', cancel)
      room.removeEventListener('input', cancel)
    })
  }, { immediate: true })
  return inviting
}
