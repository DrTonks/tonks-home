import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { PetType } from '@/stores/petEnv'
import type { SpeechBubbleApi } from './useSpeechBubble'

type Speaker = {
  pet: PetType
  bubble: SpeechBubbleApi
  busy: () => boolean
  dragReaction?: () => number
  repositioning?: () => boolean
  speakDiary?: (text: string, cue: unknown) => boolean
  panel: () => HTMLElement | null
  figure: () => HTMLElement | null | undefined
}

export const panelSpeaker = shallowRef<Speaker>()
export function usePanelSpeaker(current: Speaker, enabled: () => boolean = () => true) {
  onMounted(() => watch(enabled, active => {
    if (active) panelSpeaker.value = current
    else if (panelSpeaker.value === current) panelSpeaker.value = undefined
  }, { immediate: true }))
  onScopeDispose(() => { if (panelSpeaker.value === current) panelSpeaker.value = undefined })
}

const lines = {
  calendar: { static: '记在这一天了。', live2d: '老板，帮你记在日历上啦！', nichika: '嗯，已经写进日历了。' },
  memory: { static: '嗯，这次记住了。', live2d: '记好啦，老板！', nichika: '这下就不会记错了。' },
  help: { static: '点一下命令，就能填到下面。', live2d: '老板，点一条命令就不用自己敲啦！', nichika: '试试点一下？命令会填到下面哦。' },
}
type Cue = keyof typeof lines
const reacted = new WeakSet<HTMLElement>()
const nextCue = { calendar: 0, memory: 0, help: 0 }

// Only an event and the foreground panel matter. No form data, API or polling.
export function usePanelFeedback(kind: Cue, enabled: () => boolean) {
  const saved = ref(false)
  const hint = kind === 'help'
  watch([panelSpeaker, () => panelSpeaker.value?.panel(), enabled, saved],
    ([current, panel, active, changed], _, cleanup) => {
      if (!current || !active || !panel || panel.dataset.petPanel !== kind) {
        saved.value = false
        return
      }
      if ((!hint && !changed) || reacted.has(panel) || performance.now() < nextCue[kind]) return
      const { bubble, pet } = current
      let revision: number | undefined
      let motion: Animation | undefined
      // A local save can resize the dialog and send a seated pet to its new edge.
      // Wait only for that movement, never for unrelated speech, music or input.
      let stopWaiting: (() => void) | undefined
      const respond = () => {
        stopWaiting?.()
        clearTimeout(timer)
        if (document.hidden || !document.hasFocus() || current.busy() || bubble.visible.value ||
            !enabled() || panel !== current.panel() || panel.dataset.state === 'closed') return
        if (!bubble.say(lines[kind][pet], true, true)) return
        revision = bubble.revision.value
        reacted.add(panel)
        nextCue[kind] = hint ? Infinity : performance.now() + 30_000
        if (hint || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        // Animate just the image. The seat, walking rig and Live2D canvas keep their state.
        motion = current.figure()?.animate([
          { transform: 'none' },
          { transform: 'translateY(3px) scaleY(.96)', offset: .38 },
          { transform: 'none' },
        ], { duration: 420, easing: 'ease-in-out' })
      }
      let timer = window.setTimeout(() => {
        if (hint || !current.repositioning?.()) return respond()
        stopWaiting = watch(current.repositioning, moving => {
          if (!moving) respond()
        }, { flush: 'post' })
        timer = window.setTimeout(() => stopWaiting?.(), 2500)
      }, hint ? 8000 : 700)
      function cancel() {
        stopWaiting?.()
        clearTimeout(timer)
        motion?.cancel()
        if (revision !== undefined && bubble.revision.value === revision) bubble.hide()
      }
      window.addEventListener('blur', cancel)
      document.addEventListener('visibilitychange', cancel)
      cleanup(() => {
        cancel()
        window.removeEventListener('blur', cancel)
        document.removeEventListener('visibilitychange', cancel)
      })
    })
  return {
    saved: () => { saved.value = true },
    cancel: () => { saved.value = false },
  }
}
