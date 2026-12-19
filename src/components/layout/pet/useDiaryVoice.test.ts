import { createRenderer, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useDiaryVoice } from './useDiaryVoice'
import { usePanelSpeaker } from './usePanelSpeaker'
import type { SpeechBubbleApi } from './useSpeechBubble'
vi.mock('@/api/petAi', () => ({ getPetAIClientId: () => 'visitor' }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('counts visible reading during arrival, sends only revision, and suppresses stale and repeated lines', async () => {
  vi.useFakeTimers()
  const busy = ref(true)
  const entry = ref({ day: '2026-12-07', content: '不发送正文', revision: 3 })
  const say = vi.fn(() => true)
  const hide = vi.fn()
  const bubble = { visible: ref(false), revision: ref(0), say, hide } as unknown as SpeechBubbleApi
  const request = vi.fn().mockResolvedValue({ status: 200, json: async () => ({ lines: { static: '短评' } }) })
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }))
  const app = host.createApp({
    setup() {
      usePanelSpeaker({ pet: 'static', bubble, busy: () => busy.value, figure: () => null,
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
    expect(say).toHaveBeenCalledOnce()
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
