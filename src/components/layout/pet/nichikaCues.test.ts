import { createRenderer, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/api/petAi', () => ({ getPetAIClientId: () => 'reader' }))
vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => ({ isQuestionActive: false }) }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const lines = { static: '普瑞赛斯的短评', live2d: 'U酱的短评', nichika: '又熬夜，真拿你没办法。' }
const cue = { emotion: 'wry', intensity: 2, emoji_id: 'n_flat' }
const reply = { lines, cues: { nichika: cue } }
const json = (data: unknown) => ({ ok: true, status: 200, json: async () => data })
const fetcher = vi.fn()
let unmount: (() => void) | undefined

beforeEach(() => {
  // Import the session-wide diary, news and sticker cooldowns on the same fake clock.
  vi.resetModules()
  vi.useFakeTimers()
  vi.stubEnv('VITE_NICHIKA_AI', '')
  vi.spyOn(Math, 'random').mockReturnValue(0)
  vi.stubGlobal('fetch', fetcher.mockReset())
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true, querySelector: () => null,
  }))
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function mount(data: unknown = reply) {
  const { useSpeechBubble } = await import('./useSpeechBubble')
  const { useNichikaReactions } = await import('./useNichikaReactions')
  const { usePanelSpeaker } = await import('./usePanelSpeaker')
  const { useDiaryVoice } = await import('./useDiaryVoice')
  const { useIdleNews } = await import('./useIdleNews')
  const { findReaction, reactionPicker } = await import('@/lib/petReactions')
  const panel = { dataset: { petPanel: 'diary' } } as unknown as HTMLElement
  const open = ref(true)
  const busy = ref(false)
  const dragging = ref(false)
  const page = ref({ day: '2026-12-07', content: '日记正文', revision: 7 })
  const blocked = () => open.value || busy.value
  const bubble = useSpeechBubble({ expressive: true })
  let reactions!: ReturnType<typeof useNichikaReactions>
  let offer!: ReturnType<typeof useIdleNews>
  const app = host.createApp({
    setup() {
      reactions = useNichikaReactions(bubble, blocked, () => open.value && !busy.value)
      usePanelSpeaker({
        pet: 'nichika', bubble, busy: () => busy.value || dragging.value, speakDiary: reactions.diary,
        panel: () => open.value ? panel : null, figure: () => null,
      })
      useDiaryVoice(() => open.value ? page.value : null)
      offer = useIdleNews('nichika', bubble, blocked, reactions.review)
      return () => null
    },
  })
  fetcher.mockResolvedValueOnce(json(data))
  app.mount({})
  unmount = () => app.unmount()
  await nextTick()
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetcher).toHaveBeenCalledWith('/api/pet/diary/2026-12-07', expect.objectContaining({ body: '{"revision":7}' }))
  return { bubble, reactions, open, busy, dragging, page, offer, findReaction, reactionPicker }
}

it('allows reading again when focus was lost before the first diary glyph', async () => {
  const { bubble } = await mount()
  await vi.advanceTimersByTimeAsync(134)
  expect(bubble.cursor.value.end).toBe(0)
  window.dispatchEvent(new Event('blur'))
  await nextTick()
  expect(bubble.visible.value).toBe(false)
  fetcher.mockResolvedValueOnce(json(reply))
  window.dispatchEvent(new Event('focus'))
  await nextTick()
  await vi.advanceTimersByTimeAsync(5135)
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(bubble.cursor.value.end).toBe(1)
})

it('keeps typing the same diary line while the portrait is dragged', async () => {
  const { bubble, dragging } = await mount()
  const revision = bubble.revision.value
  dragging.value = true
  await nextTick()
  await vi.advanceTimersByTimeAsync(450)
  expect(bubble.visible.value).toBe(true)
  expect(bubble.cursor.value.end).toBeGreaterThan(0)
  dragging.value = false
  await nextTick()
  expect(bubble.revision.value).toBe(revision)
  expect(fetcher).toHaveBeenCalledOnce()
})

it('lets the active diary play its own expression and sticker inside the modal', async () => {
  const { bubble, reactions, findReaction, offer } = await mount()
  expect(bubble.mode.value).toBe('typing')
  expect(bubble.text.value).toBe(lines.nichika)
  expect(reactions.expression()).toEqual(['think2', 'rebellion', 'rebellion2'])
  expect(bubble.emoji.value).toBe('')
  await offer()
  expect(fetcher).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(5660)
  expect(bubble.mode.value).toBe('emoji')
  expect(bubble.emoji.value).toBe(findReaction('nichika', 'n_flat')!.src)
  await vi.advanceTimersByTimeAsync(3000)
  expect(bubble.visible.value).toBe(false)
  expect(reactions.expression()).toBeUndefined()
})

it.each([
  ['legacy text', { lines }],
  ['unknown mood', { lines, cues: { nichika: { ...cue, emotion: 'constructor' } } }],
  ['invalid intensity', { lines, cues: { nichika: { ...cue, intensity: true } } }],
] as const)('keeps plain speech without a stray expression or sticker for %s', async (_, data) => {
  const { bubble, reactions } = await mount(data)
  expect(bubble.text.value).toBe(lines.nichika)
  expect(reactions.expression()).toBeUndefined()
  expect(bubble.reactionId.value).toBeUndefined()
  await vi.advanceTimersByTimeAsync(2400)
  expect(bubble.mode.value).toBe('typing')
})

it('never attaches a dangling cue to the local fallback for an older two-pet response', async () => {
  const { bubble, reactions } = await mount({ ...reply, lines: { static: lines.static, live2d: lines.live2d } })
  expect(bubble.text.value).toMatch(/页|记下来/)
  expect(reactions.expression()).toBeUndefined()
  expect(bubble.reactionId.value).toBeUndefined()
})

it('rejects another character’s sticker without dropping the mood', async () => {
  const { bubble, reactions } = await mount({ lines, cues: { nichika: { ...cue, emoji_id: 'quiet_angry' } } })
  expect(bubble.reactionId.value).toBeUndefined()
  expect(reactions.expression()).toEqual(['think2', 'rebellion', 'rebellion2'])
})

it('attaches each turn to the current diary, keeps its final face on the sticker and forgets it on close', async () => {
  const text = '怎么又熬夜了呀？今天也辛苦啦。'
  const changes = [{ after: '熬夜了呀？', emotion: 'happy', intensity: 2 }]
  const { bubble, reactions, open } = await mount({
    lines: { ...lines, nichika: text }, cues: { nichika: { ...cue, changes } },
  })
  expect(reactions.turns()).toEqual([{ at: text.indexOf('今天'), lip: 'smile', face: 'excite' }])
  await vi.advanceTimersByTimeAsync(8000)
  expect(bubble.mode.value).toBe('emoji')
  expect(reactions.expression()).toEqual(['think2', 'smile', 'excite'])
  open.value = false
  await nextTick()
  expect(reactions.turns()).toEqual([])
})

it.each(['turn', 'close', 'busy', 'sing'] as const)('cancels the queued image on %s without clearing newer lyrics', async event => {
  const { page, open, busy, bubble, reactions, reactionPicker } = await mount()
  if (event === 'turn') page.value = { ...page.value, day: '2026-12-08' }
  if (event === 'busy') busy.value = true
  if (event === 'sing') bubble.showLyric('另一句')
  if (event === 'close' || event === 'sing') open.value = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(2500)
  expect(reactions.expression()).toBeUndefined()
  expect(reactionPicker.reply('nichika', cue.emoji_id)).toBeDefined()
  expect(bubble.visible.value).toBe(event === 'sing')
  if (event === 'sing') expect(bubble.original.value).toBe('另一句')
  expect(fetcher).toHaveBeenCalledOnce()
})

it.each([100, 900, 3800])('interrupts an unsolicited recommendation at %i ms for music', async delay => {
  const { bubble, open, busy, offer, reactions } = await mount()
  open.value = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(400)
  fetcher.mockResolvedValueOnce(json({ diary: false, topics: ['c'.repeat(24)] }))
    .mockResolvedValueOnce(json({ title: '小半', ...reply }))
  await offer()
  await vi.advanceTimersByTimeAsync(delay)
  expect(bubble.visible.value).toBe(true)
  busy.value = true
  await nextTick()
  expect(bubble.visible.value).toBe(false)
  expect(reactions.expression()).toBeUndefined()
  bubble.showLyric('下一首')
  await vi.advanceTimersByTimeAsync(5000)
  expect(bubble.original.value).toBe('下一首')
  expect(bubble.isMusicMode()).toBe(true)
})

it('keeps recommendation mood during sticker cooldown and respects the three-minute news interval', async () => {
  const { bubble, open, offer, reactions, findReaction, reactionPicker } = await mount()
  await vi.advanceTimersByTimeAsync(5660)
  expect(bubble.mode.value).toBe('emoji')
  open.value = false
  await nextTick()
  expect(bubble.visible.value).toBe(false)
  await vi.advanceTimersByTimeAsync(400)
  function queue(title: string, key: string) {
    const data = { title, lines, cues: { nichika: { emotion: 'curious', intensity: 1, emoji_id: 'n_curious' } } }
    fetcher.mockResolvedValueOnce(json({ diary: false, topics: [key] })).mockResolvedValueOnce(json(data))
  }
  const first = 'a'.repeat(24)
  queue('小半', first)
  await offer()
  expect(fetcher).toHaveBeenLastCalledWith('/api/pet/idle/' + first, expect.anything())
  await vi.advanceTimersByTimeAsync(600)
  expect(bubble.text.value).toBe('有人推荐了《小半》。' + lines.nichika)
  expect(reactions.expression()).toEqual(['think1', 'wait'])
  expect(bubble.reactionId.value).toBe('n_curious')
  expect(reactionPicker.reply('nichika', 'n_curious')).toBeUndefined()
  await vi.advanceTimersByTimeAsync(3000)
  expect(bubble.mode.value).toBe('typing')
  await vi.advanceTimersByTimeAsync(180_000 - 3601)
  await offer()
  expect(fetcher).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(1)
  queue('单车', 'b'.repeat(24))
  await offer()
  await vi.advanceTimersByTimeAsync(9700)
  expect(bubble.emoji.value).toBe(findReaction('nichika', 'n_curious')!.src)
})
