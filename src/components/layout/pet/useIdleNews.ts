import { petAiAvailable } from '@/lib/petAiAvailable'
import { onScopeDispose } from 'vue'
import { getPetAIClientId } from '@/api/petAi'
import type { PetType } from '@/stores/petEnv'
import type { SpeechBubbleApi } from './useSpeechBubble'

type Index = { day: string; diary: boolean; topics: string[] }
type Review = { title: string; lines?: Partial<Record<PetType, string>>; cues?: Partial<Record<PetType, unknown>> }
const key = 'pet_idle_v1:'
const memory = new Set<string>()
// The server can keep a two-pet response for three days. Temporarily skip
// only the missing voice, never the shared "read" flag for the title.
const missingUntil = new Map<PetType, Map<string, number>>()
const retryMissingMs = 6 * 60 * 60_000
const recommendation = {
  static: '最近有人向我推荐了',
  live2d: '最近有人给我安利了',
  nichika: '有人推荐了',
}
const diaryLines = {
  nichika: [
    '昨天的日记……要一起翻翻看吗？',
    '站长昨天又写了日记，点一下日期就能看哦。',
  ],
  static: [
    '昨天日记新添了一页',
    '日记似乎更新了，要不要看看？',
  ],
  live2d: [
    '叮咚！站长昨天更新日记啦，戳一下日期卡片，咱们去翻翻看！',
    '小声播报，昨天的日记有新内容哦！一起去看看站长写了啥？',
  ],
}

function seen(id: string) {
  try { return memory.has(id) || !!localStorage.getItem(key + id) }
  catch { return memory.has(id) }
}

function remember(id: string) {
  memory.add(id)
  try { localStorage.setItem(key + id, '1') } catch { /* session-only fallback */ }
}

// All pets use the existing 28s idle slot. A reply belongs to that slot only:
// switching pets, a newer bubble, a song or an interaction invalidates it.
let nextCheck = 0
export function useIdleNews(pet: PetType, bubble: Pick<SpeechBubbleApi, 'visible' | 'revision' | 'say'>,
  busy: () => boolean, sayReview?: (text: string, cue: unknown, prefixLength: number) => boolean) {
  let request: AbortController | undefined
  let disposed = false
  let nextIndexCheck = 0
  onScopeDispose(() => {
    disposed = true
    request?.abort()
  })

  function occupied() {
    return disposed || document.hidden || !document.hasFocus() || busy() || bubble.visible.value ||
      !!document.querySelector('[role="dialog"][data-state="open"],dialog[open],textarea:focus,input:focus,[contenteditable="true"]:focus')
  }

  return async function offer(): Promise<boolean> {
    if (occupied()) return true
    if (Date.now() < Math.max(nextCheck, nextIndexCheck) || Math.random() >= .35) return false
    nextCheck = Date.now() + 90_000
    const revision = bubble.revision.value
    const controller = new AbortController()
    request = controller
    const { signal } = controller
    const cancel = () => controller.abort()
    const interrupted = () => signal.aborted || occupied() || revision !== bubble.revision.value
    const events = ['blur', 'pointerdown', 'keydown', 'pagehide'] as const
    events.forEach(name => window.addEventListener(name, cancel))
    document.addEventListener('visibilitychange', cancel)
    const timer = setTimeout(cancel, 23_000)
    try {
      const res = await fetch('/api/pet/idle', { credentials: 'omit', signal })
      if (!res.ok) return interrupted()
      const data: Index = await res.json()
      if (interrupted()) return true
      const dayKey = 'diary:' + data.day
      if (data.diary && !seen(dayKey)) {
        const lines = diaryLines[pet]
        if (bubble.say(lines[Math.floor(Math.random() * lines.length)])) {
          remember(dayKey)
          nextCheck = Date.now() + 180_000
        }
        return true
      }
      if (!petAiAvailable(pet)) return false
      const unread = data.topics.filter(t => /^[a-f0-9]{24}$/.test(t) && !seen(t))
      const deferred = missingUntil.get(pet) ?? new Map<string, number>()
      const now = Date.now()
      for (const [t, until] of deferred) {
        if (until <= now || !unread.includes(t)) deferred.delete(t)
      }
      const topic = unread.find(t => !deferred.has(t))
      if (!topic) {
        // A missing voice must not delay a different pet's next idle slot.
        if (unread.length) nextIndexCheck = now + 15 * 60_000
        else nextCheck = now + 15 * 60_000
        return false
      }
      const response = await fetch('/api/pet/idle/' + topic, {
        method: 'POST', credentials: 'omit', signal, headers: { 'X-Client-ID': getPetAIClientId() },
      })
      if (!response.ok || response.status === 204) return interrupted()
      const { title, lines, cues }: Review = await response.json()
      if (interrupted() || seen(topic)) return true
      const line = lines?.[pet]
      if (typeof line !== 'string' || !line.trim()) {
        deferred.set(topic, Date.now() + retryMissingMs)
        missingUntil.set(pet, deferred)
        if (unread.every(t => deferred.has(t))) nextIndexCheck = Date.now() + 15 * 60_000
        return true
      }
      const text = recommendation[pet] + '《' + title + '》。' + line
      if (title && (sayReview ? sayReview(text, cues?.[pet], text.length - line.length) : bubble.say(text))) {
        remember(topic)
        nextCheck = Date.now() + 180_000
      }
      return true
    } catch {
      // Before the backend is upgraded or when offline, keep the old chatter.
      return interrupted()
    } finally {
      clearTimeout(timer)
      events.forEach(name => window.removeEventListener(name, cancel))
      document.removeEventListener('visibilitychange', cancel)
      request = undefined
    }
  }
}
