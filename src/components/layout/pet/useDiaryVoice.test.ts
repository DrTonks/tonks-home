import { createRenderer, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useSpeechBubble } from './useSpeechBubble'
vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => ({ isQuestionActive: false }) }))
vi.mock('@/api/petAi', () => ({ getPetAIClientId: () => 'visitor' }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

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
  const bubble = useSpeechBubble()
  const say = vi.spyOn(bubble, 'say')
  const hide = vi.spyOn(bubble, 'hide')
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
    await vi.advanceTimersByTimeAsync(45)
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

async function readingSession() {
  vi.resetModules()
  vi.stubEnv('VITE_NICHIKA_AI', '')
  vi.useFakeTimers()
  const { useDiaryVoice } = await import('./useDiaryVoice')
  const { usePanelSpeaker } = await import('./usePanelSpeaker')
  const dragging = ref(false)
  const protest = ref(-1)
  const first = { day: '2026-12-07', content: '正文', revision: 1 }
  const page = ref<typeof first | null>(first)
  const bubble = useSpeechBubble()
  vi.spyOn(bubble, 'say')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const response = { status: 200, json: async () => ({ lines: { static: '这页的短评' } }) }
  const request = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }))
  const app = host.createApp({
    setup() {
      usePanelSpeaker({
        pet: 'static', bubble,
        busy: () => dragging.value, dragReaction: () => protest.value, figure: () => null,
        panel: () => ({ dataset: { petPanel: 'diary' } } as unknown as HTMLElement),
      })
      useDiaryVoice(() => page.value)
      return () => null
    },
  })
  app.mount({})
  await nextTick()
  return { app, dragging, protest, page, first, bubble, response, request }
}

it('keeps elapsed reading time when the five-second mark falls during a drag', async () => {
  const { app, dragging, bubble, request } = await readingSession()
  try {
    await vi.advanceTimersByTimeAsync(4500)
    dragging.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(2000)
    expect(request).not.toHaveBeenCalled()
    dragging.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledOnce()
    expect(bubble.say).toHaveBeenCalledOnce()
  } finally { app.unmount() }
})

it('keeps one in-flight result through a drag and its protest, then starts cooldown at delivery', async () => {
  const { app, dragging, protest, page, first, bubble, response, request } = await readingSession()
  try {
    let finish!: (value: typeof response) => void
    request.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await vi.advanceTimersByTimeAsync(5000)
    dragging.value = true
    bubble.visible.value = true
    protest.value = ++bubble.revision.value
    await nextTick()
    finish(response)
    await vi.advanceTimersByTimeAsync(30000)
    dragging.value = false
    await nextTick()
    expect(bubble.say).not.toHaveBeenCalled()
    bubble.hide()
    await nextTick()
    expect(bubble.say).toHaveBeenCalledWith('这页的短评', true, true)
    dragging.value = true
    await nextTick()
    dragging.value = false
    await nextTick()
    expect(bubble.say).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(45)
    expect(bubble.cursor.value.end).toBe(1)
    page.value = { ...first, day: '2026-12-08' }
    await nextTick()
    await vi.advanceTimersByTimeAsync(59999)
    expect(request).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledTimes(2)
  } finally { app.unmount() }
})

it('gives a new conversation priority even after a previous drag protest', async () => {
  const { app, request, response, bubble, dragging, protest } = await readingSession()
  try {
    let finish!: (value: typeof response) => void
    request.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await vi.advanceTimersByTimeAsync(5000)
    dragging.value = true
    bubble.sayReply({ text: '松手啦' }, true, true)
    protest.value = bubble.revision.value
    await nextTick()
    dragging.value = false
    bubble.hide()
    await nextTick()
    bubble.sayReply({ text: '新的互动' }, true, true)
    await nextTick()
    finish(response)
    await vi.advanceTimersByTimeAsync(8000)
    expect(bubble.say).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledOnce()
  } finally { app.unmount() }
})

it('does not drop a pending generation check when its retry falls during a drag', async () => {
  const { app, dragging, bubble, request } = await readingSession()
  try {
    request.mockResolvedValueOnce({ status: 202 })
    await vi.advanceTimersByTimeAsync(5000)
    dragging.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(4000)
    expect(bubble.say).not.toHaveBeenCalled()
    dragging.value = false
    await nextTick()
    expect(bubble.say).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledTimes(2)
  } finally { app.unmount() }
})

it.each(['close', 'turn', 'blur', 'no-content', 'network'] as const)(
  'does not spend a page or the cooldown without speech on %s', async reason => {
    const { app, dragging, page, first, bubble, request, response } = await readingSession()
    try {
      let finish!: (value: typeof response) => void
      if (reason === 'no-content') request.mockResolvedValueOnce({ status: 204 })
      else if (reason === 'network') request.mockRejectedValueOnce(new Error('offline'))
      else request.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      await vi.advanceTimersByTimeAsync(5000)
      dragging.value = true
      await nextTick()
      finish?.(response)
      await vi.advanceTimersByTimeAsync(1)
      if (reason === 'blur') window.dispatchEvent(new Event('blur'))
      else page.value = reason === 'turn' ? { ...first, day: '2026-12-08' } : null
      await nextTick()
      dragging.value = false
      await nextTick()
      expect(bubble.say).not.toHaveBeenCalled()
      page.value = first
      window.dispatchEvent(new Event('focus'))
      await nextTick()
      await vi.advanceTimersByTimeAsync(4999)
      expect(request).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      expect(request).toHaveBeenCalledTimes(2)
      expect(bubble.say).toHaveBeenCalledOnce()
    } finally { app.unmount() }
  },
)
