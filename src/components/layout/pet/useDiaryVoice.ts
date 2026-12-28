import { petAiAvailable } from '@/lib/petAiAvailable'
import { onMounted, onScopeDispose, ref, computed, watch } from 'vue'
import { getPetAIClientId } from '@/api/petAi'
import type { DiaryPage } from '@/api/diary'
import { panelSpeaker } from './usePanelSpeaker'

let nextSpeech = 0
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
    const { day, revision: pageRevision } = page
    const earliest = Math.max(performance.now() + 5000, nextSpeech)
    const { bubble, pet, busy, dragReaction, speakDiary } = current
    const controller = new AbortController()
    const ready = computed(() => !busy() && !bubble.visible.value)
    const stillReading = () => !controller.signal.aborted && focused.value &&
      reading() === page && speaker.value === current
    let spoken: number | undefined
    let stopFirstGlyph: (() => void) | undefined
    let timeout = 0
    let retry = 0
    let started = false
    let protestRevision: number | undefined
    let pending: { line: string; cue: unknown } | undefined

    // A request belongs to this reading session. Only a delivered line spends
    // the page's one comment and starts the shared cooldown.
    function deliver() {
      if (!pending || !stillReading() || !ready.value) return
      const { line, cue } = pending
      const delivered = speakDiary ? speakDiary(line, cue) : bubble.say(line, true, true)
      if (!delivered) return
      pending = undefined
      spoken = bubble.revision.value
      // The typewriter starts with an empty bubble. A page change, blur or
      // replacement before its first glyph must not consume the comment.
      stopFirstGlyph = watch([bubble.cursor, bubble.revision], ([cursor, revision]) => {
        if (revision !== spoken || !cursor.end || !bubble.visible.value || !stillReading()) return
        seen.add(day)
        nextSpeech = performance.now() + 60_000 + Math.random() * 60_000
      }, { once: true, flush: 'post' })
    }

    async function requestLine(attempt = 0) {
      if (!stillReading()) return
      if (!attempt) {
        if (started || !ready.value) return
        started = true
        timeout = window.setTimeout(() => controller.abort(), 25_000)
      }
      try {
        const response = await fetch('/api/pet/diary/' + encodeURIComponent(day), {
          method: 'POST', credentials: 'omit', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', 'X-Client-ID': getPetAIClientId() },
          body: JSON.stringify({ revision: pageRevision }),
        })
        if (!stillReading()) return
        // A drag need not interrupt bounded polling for an existing generation.
        if (response.status === 202 && attempt < 3) {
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
        if (!validLine(line) || !stillReading()) return
        clearTimeout(timeout)
        pending = { line, cue }
        deliver()
      } catch { /* Reading works without AI. */ }
    }

    const stop = watch([ready, bubble.revision], ([free, revision], [, previous], reset) => {
      if (spoken !== undefined) return
      if (started && revision !== previous) {
        // Only the drag protest and its own dismissal may interrupt a pending
        // comment. A click or a later conversation still takes precedence.
        if (revision === dragReaction?.()) protestRevision = revision
        else if (previous === protestRevision && !bubble.visible.value) protestRevision = undefined
        else return controller.abort()
      }
      if (!free) return
      if (started) return deliver()
      const timer = window.setTimeout(() => void requestLine(), Math.max(0, earliest - performance.now()))
      reset(() => clearTimeout(timer))
    }, { immediate: true })
    cleanup(() => {
      stop()
      stopFirstGlyph?.()
      controller.abort()
      clearTimeout(timeout)
      clearTimeout(retry)
      if (spoken !== undefined && bubble.revision.value === spoken) bubble.hide()
    })
  }, { immediate: true })
}
