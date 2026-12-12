import { onScopeDispose } from 'vue'
import { getPetAIClientId } from '@/api/petAi'
import type { PetType } from '@/stores/petEnv'
import type { SpeechBubbleApi } from './useSpeechBubble'

type Index = { day: string; diary: boolean; topics: string[] }
type Review = { title: string; lines: Record<PetType, string> }
const key = 'pet_idle_v1:'
const memory = new Set<string>()
const diaryLines = {
  static: [
    '昨天，站长给日记添了一页。若有片刻闲暇，不妨翻开看看。',
    '站长把昨天的一小段时光留在了日记里。就在日期卡片那儿。',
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

// Both pets use the existing 28s idle slot. A reply belongs to that slot only:
// switching pets, a newer bubble, a song or an interaction invalidates it.
let nextCheck = 0
export function useIdleNews(pet: PetType, bubble: Pick<SpeechBubbleApi, 'visible' | 'revision' | 'say'>,
  busy: () => boolean) {
  let request: AbortController | undefined
  let disposed = false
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
    if (Date.now() < nextCheck || Math.random() >= .35) return false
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
      const res = await fetch('/api/pet/idle', { signal })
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
      const topic = data.topics.find(t => /^[a-f0-9]{24}$/.test(t) && !seen(t))
      if (!topic) {
        nextCheck = Date.now() + 15 * 60_000
        return false
      }
      const response = await fetch('/api/pet/idle/' + topic, {
        method: 'POST', signal, headers: { 'X-Client-ID': getPetAIClientId() },
      })
      if (!response.ok || response.status === 204) return interrupted()
      const { title, lines }: Review = await response.json()
      if (interrupted() || seen(topic)) return true
      const line = pet === 'static' ? '最近有人向我推荐了' : '最近有人给我安利了'
      if (title && lines?.[pet] && bubble.say(line + '《' + title + '》。' + lines[pet])) {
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
