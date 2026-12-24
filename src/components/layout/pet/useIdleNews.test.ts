import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import type { PetType } from '@/stores/petEnv'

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
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

async function mount(pet: PetType = 'static') {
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

it('does not consume a recommendation until there is a line for Nichika', async () => {
  vi.stubEnv('VITE_API_TARGET', 'https://example.org')
  vi.stubEnv('VITE_NICHIKA_AI', '')
  const { bubble, offer, scope } = await mount('nichika')
  const index = json({ ...board, diary: false })
  fetcher.mockResolvedValueOnce(index).mockResolvedValueOnce(json(reply))
  await offer()
  expect(bubble.say).not.toHaveBeenCalled()
  expect(localStorage.getItem('pet_idle_v1:' + topic)).toBeFalsy()
  vi.advanceTimersByTime(91_000)
  fetcher.mockResolvedValueOnce(index).mockResolvedValueOnce(json({ ...reply, lines: { nichika: '合唱吧。' } }))
  await offer()
  expect(bubble.say).toHaveBeenCalledWith('有人推荐了《小半》。合唱吧。')
  scope.stop()
})

it('skips a two-pet cache entry on the next idle slot without marking it read for another pet', async () => {
  vi.stubEnv('VITE_NICHIKA_AI', '')
  const second = 'b'.repeat(24)
  const index = json({ ...board, diary: false, topics: [topic, second] })
  const n = await mount('nichika')
  fetcher.mockResolvedValueOnce(index).mockResolvedValueOnce(json(reply))
  await n.offer()
  expect(fetcher).toHaveBeenLastCalledWith('/api/pet/idle/' + topic, expect.anything())
  expect(n.bubble.say).not.toHaveBeenCalled()
  vi.advanceTimersByTime(89_000)
  await n.offer()
  expect(fetcher).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(2_000)
  fetcher.mockResolvedValueOnce(index).mockResolvedValueOnce(json({ title: '第二首', lines: { nichika: '合唱吧。' } }))
  await n.offer()
  expect(fetcher).toHaveBeenCalledTimes(4)
  expect(fetcher).toHaveBeenLastCalledWith('/api/pet/idle/' + second, expect.anything())
  expect(n.bubble.say).toHaveBeenCalledWith('有人推荐了《第二首》。合唱吧。')
  expect(localStorage.getItem('pet_idle_v1:' + topic)).toBeFalsy()
  expect(localStorage.getItem('pet_idle_v1:' + second)).toBe('1')
  n.scope.stop()
  vi.advanceTimersByTime(181_000)
  const u = await mount('live2d')
  fetcher.mockResolvedValueOnce(index).mockResolvedValueOnce(json(reply))
  await u.offer()
  expect(fetcher).toHaveBeenLastCalledWith('/api/pet/idle/' + topic, expect.anything())
  expect(u.bubble.say).toHaveBeenCalledWith('最近有人给我安利了《小半》。好想哼一段！')
  u.scope.stop()
})

it('allows opting out on an old development proxy', async () => {
  vi.stubEnv('VITE_API_TARGET', 'https://example.org')
  vi.stubEnv('VITE_NICHIKA_AI', 'false')
  const { bubble, offer, scope } = await mount('nichika')
  fetcher.mockResolvedValueOnce(json({ ...board, diary: false }))
  await offer()
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(bubble.say).not.toHaveBeenCalled()
  scope.stop()
})
