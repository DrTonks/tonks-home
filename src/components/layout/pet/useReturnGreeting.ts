import { onMounted, onScopeDispose } from 'vue'

export const greetings = {
  short: '啊，回来啦。',
  wry: '回来啦。……我可没在等你哦？',
  new: '欢迎回来！今天想听什么？',
  resume: '回来啦。要从刚才的地方接着听吗？',
}
export type Greeting = keyof typeof greetings

export function returnLine(away: number, paused: boolean, hour: number, previous?: Greeting): Greeting | undefined {
  if (away < 30_000) return
  if (away < 120_000 || hour >= 23 || hour < 6) return 'short'
  if (paused && previous !== 'resume') return 'resume'
  if (away >= 600_000 && previous !== 'wry') return 'wry'
  return previous === 'new' ? 'short' : 'new'
}

// A restored history entry or a tab opened in the background isn't a return.
export function useReturnGreeting(resident: () => boolean, ready: () => boolean,
  paused: () => boolean, greet: (key: Greeting) => boolean) {
  let hiddenAt: number | undefined
  let next = 0
  let previous: Greeting | undefined
  let timer = 0
  let leaving = false
  const abort = new AbortController()
  const cancel = () => clearTimeout(timer)
  function visibility() {
    cancel()
    if (document.hidden) {
      hiddenAt = !leaving && resident() ? Date.now() : undefined
      return
    }
    if (hiddenAt === undefined) return
    const now = Date.now()
    const away = now - hiddenAt
    hiddenAt = undefined
    if (leaving || now < next || !resident()) return
    const key = returnLine(away, paused(), new Date(now).getHours(), previous)
    if (!key) return
    timer = window.setTimeout(() => {
      if (document.hidden || !document.hasFocus() || !resident() || !ready()) return
      if (greet(key)) {
        next = Date.now() + 300_000
        previous = key
      }
    }, 650)
  }
  onMounted(() => {
    const options = { signal: abort.signal }
    document.addEventListener('visibilitychange', visibility, options)
    window.addEventListener('pagehide', () => { leaving = true; hiddenAt = undefined; cancel() }, options)
    window.addEventListener('pageshow', () => { leaving = false; hiddenAt = undefined; cancel() }, options)
    window.addEventListener('pointerdown', cancel, options)
    window.addEventListener('keydown', cancel, options)
    window.addEventListener('wheel', cancel, { ...options, passive: true })
  })
  onScopeDispose(() => { cancel(); abort.abort() })
}
