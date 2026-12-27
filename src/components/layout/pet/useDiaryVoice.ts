import { petAiAvailable } from '@/lib/petAiAvailable'
import { onMounted, onScopeDispose, ref, computed, watch } from 'vue'
import { getPetAIClientId } from '@/api/petAi'
import type { DiaryPage } from '@/api/diary'
import { panelSpeaker } from './usePanelSpeaker'

let nextAttempt = 0
const quietLines = [
  '等一下，这页我还想再看一会儿。',
  '嗯……先陪你把这一页看完吧。',
  '记下来的事，过一阵再看，感觉会不一样吧？',
]
function validLine(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 50 && !!value.trim()
}

export function useDiaryVoice(reading: () => DiaryPage | null) {
  const speaker = computed(() => panelSpeaker.value?.panel()?.dataset.petPanel === 'diary'
    ? panelSpeaker.value : undefined)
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
    if (!active || !page || !current || !petAiAvailable(current.pet) || seen.has(page.day)) return
    const earliest = performance.now() + 5000
    const { bubble, pet, busy, speakDiary } = current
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
          method: 'POST', credentials: 'omit', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'X-Client-ID': getPetAIClientId() },
          body: JSON.stringify({ revision: page!.revision }),
        })
        // Another visitor already owns this generation. Only check its result.
        if (response.status === 202 && attempt < 3 && available()) {
          retry = window.setTimeout(() => void requestLine(attempt + 1), 4000)
          return
        }
        if (response.status !== 200) return
        const { lines, cues } = await response.json()
        let line: unknown = lines?.[pet]
        const cue = validLine(line) ? cues?.[pet] : undefined
        // Only fill the gap in a valid legacy response. Stay quiet on HTTP
        // errors, malformed data, disabled AI or a changed reading session.
        if (pet === 'nichika' && !validLine(line) && validLine(lines?.static) && validLine(lines?.live2d)) {
          line = quietLines[Math.floor(Math.random() * quietLines.length)]
        }
        if (!validLine(line) || !available() || bubble.revision.value !== revision) return
        const delivered = speakDiary
          ? speakDiary(line, cue)
          : bubble.say(line, true, true)
        if (delivered) spoken = bubble.revision.value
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
