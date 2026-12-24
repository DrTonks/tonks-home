import { createRenderer, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { SpeechBubbleApi } from './useSpeechBubble'
vi.mock('@/api/petAi', () => ({ getPetAIClientId: () => 'visitor' }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it.each(['static', 'live2d', 'nichika', 'legacy', 'unavailable', 'malformed', 'interrupted'] as const)(
  'waits for visible reading and picks the right line for %s', async scenario => {
  const pet = scenario === 'static' || scenario === 'live2d' ? scenario : 'nichika'
  // Each session has a global cooldown shared by all personas.
  vi.resetModules()
  vi.stubEnv('VITE_API_TARGET', 'https://example.org')
  vi.stubEnv('VITE_NICHIKA_AI', '')
  const { useDiaryVoice } = await import('./useDiaryVoice')
  const { usePanelSpeaker } = await import('./usePanelSpeaker')
  const lines = { static: '普瑞赛斯的短评', live2d: 'U酱的短评', nichika: '日花的短评' }
  vi.useFakeTimers()
  const busy = ref(true)
  const entry = ref({ day: '2026-12-07', content: '不发送正文', revision: 3 })
  const say = vi.fn(() => true)
  const hide = vi.fn()
  const bubble = { visible: ref(false), revision: ref(0), say, hide } as unknown as SpeechBubbleApi
  const request = vi.fn().mockResolvedValue({
    status: scenario === 'unavailable' ? 204 : 200,
    json: async () => {
      if (scenario === 'malformed') return {}
      if (scenario === 'interrupted') bubble.revision.value++
      if (scenario === 'legacy' || scenario === 'interrupted') return { lines: { ...lines, nichika: '  ' } }
      return { lines }
    },
  })
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }))
  const app = host.createApp({
    setup() {
      usePanelSpeaker({ pet, bubble, busy: () => busy.value, figure: () => null,
        panel: () => ({ dataset: { petPanel: 'diary' } } as unknown as HTMLElement) })
      useDiaryVoice(() => entry.value)
      return () => null
    },
  })
  app.mount({})
  try {
    await nextTick()
    await vi.advanceTimersByTimeAsync(4000)
    busy.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(999)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledWith('/api/pet/diary/2026-12-07', expect.objectContaining({ body: '{"revision":3}' }))
    if (scenario === 'malformed' || scenario === 'unavailable' || scenario === 'interrupted') {
      expect(say).not.toHaveBeenCalled()
      expect(request).toHaveBeenCalledOnce()
      return
    }
    expect(say).toHaveBeenCalledOnce()
    expect(say).toHaveBeenCalledWith(scenario === 'legacy' ? expect.stringMatching(/页|记下来/) : lines[pet], true, true)
    const first = entry.value
    entry.value = { ...first, day: '2026-12-09' }
    await nextTick()
    expect(hide).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(59000)
    expect(request).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('blur'))
    await nextTick()
    await vi.advanceTimersByTimeAsync(65000)
    expect(request).toHaveBeenCalledOnce()
    entry.value = first
    window.dispatchEvent(new Event('focus'))
    await nextTick()
    await vi.advanceTimersByTimeAsync(6000)
    expect(request).toHaveBeenCalledOnce()
  } finally { app.unmount() }
})
