import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { getPetAIClientId } from '@/api/petAi'
import type { DiaryPage } from '@/api/diary'
import type { PetType } from '@/stores/petEnv'
import type { SpeechBubbleApi } from './useSpeechBubble'

type Speaker = { pet: PetType; bubble: SpeechBubbleApi; busy: () => boolean }
const speaker = shallowRef<Speaker>()
let nextAttempt = 0

// Only mounted desktop pets can receive a line. No diary text passes through here.
export function useDiarySpeaker(pet: PetType, bubble: SpeechBubbleApi, busy: () => boolean) {
  const current = { pet, bubble, busy }
  onMounted(() => { speaker.value = current })
  onScopeDispose(() => { if (speaker.value === current) speaker.value = undefined })
}

export function useDiaryVoice(reading: () => DiaryPage | null) {
  const seen = new Set<string>()
  const focused = ref(false)
  const focus = () => { focused.value = !document.hidden && document.hasFocus() }
  const events = ['blur', 'focus', 'pagehide', 'pageshow'] as const
  onMounted(() => {
    focus()
    window.addEventListener('focus', focus)
    window.addEventListener('pageshow', focus)
    window.addEventListener('blur', blur)
    window.addEventListener('pagehide', blur)
    document.addEventListener('visibilitychange', focus)
  })
  function blur() { focused.value = false }
  onScopeDispose(() => {
    for (const name of events) window.removeEventListener(name, name === 'focus' || name === 'pageshow' ? focus : blur)
    document.removeEventListener('visibilitychange', focus)
  })

  watch([reading, speaker, focused], ([page, current, active], _, cleanup) => {
    if (!active || !page || !current || seen.has(page.day)) return
    const earliest = performance.now() + 5000
    const { bubble, pet, busy } = current
    const controller = new AbortController()
    let spoken: number | undefined
    let timeout = 0
    let retry = 0
    const available = () => !controller.signal.aborted && focused.value && !busy() &&
      !bubble.visible.value && reading() === page && speaker.value === current

    async function requestLine(attempt = 0) {
      if (!available()) return
      if (!attempt) {
        seen.add(page!.day)
        nextAttempt = performance.now() + 60_000 + Math.random() * 60_000
        timeout = window.setTimeout(() => controller.abort(), 25_000)
      }
      const revision = bubble.revision.value
      try {
        const response = await fetch('/api/pet/diary/' + encodeURIComponent(page!.day), {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'X-Client-ID': getPetAIClientId() },
          body: JSON.stringify({ revision: page!.revision }),
        })
        // Another visitor already owns this generation. Only check its result.
        if (response.status === 202 && attempt < 3 && available()) {
          retry = window.setTimeout(() => void requestLine(attempt + 1), 4000)
          return
        }
        if (response.status !== 200) return
        const line = (await response.json()).lines?.[pet]
        if (typeof line === 'string' && line.length <= 50 && available() &&
            bubble.revision.value === revision && bubble.say(line, true, true)) spoken = bubble.revision.value
      } catch { /* Reading works without AI. */ }
    }

    // A busy pet may finish a walk or greeting while this page stays open.
    const stop = watch(() => !busy() && !bubble.visible.value, (ready, _, reset) => {
      if (!ready || seen.has(page.day)) return
      const timer = window.setTimeout(() => void requestLine(), Math.max(0, Math.max(earliest, nextAttempt) - performance.now()))
      reset(() => clearTimeout(timer))
    }, { immediate: true })
    cleanup(() => {
      stop()
      controller.abort()
      clearTimeout(timeout)
      clearTimeout(retry)
      if (spoken !== undefined && bubble.revision.value === spoken) bubble.hide()
    })
  }, { immediate: true })
}
