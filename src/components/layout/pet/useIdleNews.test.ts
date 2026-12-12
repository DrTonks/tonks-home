import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

const topic = 'a'.repeat(24)
const board = { day: '2026-12-12', diary: true, topics: [topic] }
const reply = { title: '小半', lines: { static: '安静的旋律。', live2d: '好想哼一段！' } }
const fetcher = vi.fn()
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const saved = new Map()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true, querySelector: () => null }))
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k), setItem: (k: string, v: string) => saved.set(k, v) })
  vi.stubGlobal('fetch', fetcher.mockReset())
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function mount(pet: 'static' | 'live2d' = 'static') {
  const { useIdleNews } = await import('./useIdleNews')
  const bubble = { visible: ref(false), revision: ref(0), say: vi.fn(() => true) }
  const scope = effectScope()
  const offer = scope.run(() => useIdleNews(pet, bubble, () => false))!
  return { bubble, offer, scope }
}
const json = (data: unknown) => ({ ok: true, json: async () => data })

it('shares reminders across pets and reloads, with diary first and no duplicate search', async () => {
  const pu = await mount()
  fetcher.mockResolvedValue(json(board))
  await pu.offer()
  expect(pu.bubble.say).toHaveBeenCalledWith(expect.stringContaining('昨天'))
  expect(fetcher).toHaveBeenCalledTimes(1)
  pu.scope.stop()
  const u = await mount('live2d')
  await u.offer()
  expect(fetcher).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(181_000)
  fetcher.mockResolvedValueOnce(json(board)).mockResolvedValueOnce(json(reply))
  await u.offer()
  expect(u.bubble.say).toHaveBeenCalledWith('最近有人给我安利了《小半》。好想哼一段！')
  u.scope.stop()
  vi.resetModules()
  const again = await mount()
  await again.offer()
  expect(again.bubble.say).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenCalledTimes(4)
  again.scope.stop()
})

it('does not mark blocked or interrupted bubbles read', async () => {
  const { bubble, offer, scope } = await mount()
  bubble.visible.value = true
  await offer()
  expect(fetcher).not.toHaveBeenCalled()
  bubble.visible.value = false
  fetcher.mockResolvedValue(json(board))
  bubble.say.mockReturnValueOnce(false)
  await offer()
  vi.advanceTimersByTime(91_000)
  await offer()
  expect(bubble.say).toHaveBeenCalledTimes(2)
  scope.stop()
})

it.each(['talk', 'hide', 'unmount'])('discards a stale search on %s', async reason => {
  const { bubble, offer, scope } = await mount()
  fetcher.mockResolvedValueOnce(json({ ...board, diary: false })).mockImplementationOnce(() => {
    if (reason === 'talk') bubble.revision.value++
    if (reason === 'hide') document.dispatchEvent(new Event('visibilitychange'))
    if (reason === 'unmount') scope.stop()
    return json(reply)
  })
  await offer()
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(bubble.say).not.toHaveBeenCalled()
  expect(localStorage.getItem('pet_idle_v1:' + topic)).toBeFalsy()
  scope.stop()
})
