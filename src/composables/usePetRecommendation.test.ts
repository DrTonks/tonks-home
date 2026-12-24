import { effectScope, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { submitRecommendation } = vi.hoisted(() => ({ submitRecommendation: vi.fn() }))

vi.mock('@/api/recommendations', () => ({
  recommendationCategoryForQuestion: (id: string) => (id === 'q_recent_anime' ? 'anime' : null),
  submitRecommendation,
}))

import { usePetRecommendation } from './usePetRecommendation'

describe('usePetRecommendation', () => {
  beforeEach(() => {
    submitRecommendation.mockReset()
    submitRecommendation.mockResolvedValue({})
  })

  it('submits only the cached city name and continues after a successful save', async () => {
    const continued = vi.fn()
    const recommendation = usePetRecommendation(
      () => 'q_recent_anime',
      () => 'Tonks',
      () => '福州',
      continued,
    )

    await recommendation.recommend('缎带英雄')

    expect(submitRecommendation).toHaveBeenCalledWith({
      category: 'anime',
      content: '缎带英雄',
      user_name: 'Tonks',
      city: '福州',
    })
    expect(continued).toHaveBeenCalledWith('缎带英雄', true)
  })

  it('omits city when no cached city is available', async () => {
    const recommendation = usePetRecommendation(
      () => 'q_recent_anime',
      () => null,
      () => null,
      vi.fn(),
    )

    await recommendation.recommend('缎带英雄')

    expect(submitRecommendation).toHaveBeenCalledWith({
      category: 'anime',
      content: '缎带英雄',
    })
  })

  function pendingSave() {
    let resolve!: () => void
    let reject!: (reason: Error) => void
    submitRecommendation.mockReturnValueOnce(new Promise<void>((yes, no) => {
      resolve = yes
      reject = no
    }))
    return { resolve, reject }
  }

  function mount() {
    const scope = effectScope()
    const question = ref<{ id: string } | null>({ id: 'q_recent_anime' })
    const continued = vi.fn()
    const recommendation = scope.run(() => usePetRecommendation(
      () => question.value?.id, () => null, () => null, continued,
    ))!
    return { scope, question, continued, ...recommendation }
  }

  it.each(['q_name', 'q_birthday', 'q_recent_anime'])('ignores an answer after closing and opening %s in the same tick', async id => {
    const t = mount()
    const old = pendingSave()
    const request = t.recommend('旧推荐')
    t.question.value = null
    t.question.value = { id }
    old.resolve()
    await request
    expect(t.continued).not.toHaveBeenCalled()
    expect(t.state.value).toBe('idle')
    t.scope.stop()
  })

  it.each(['resolve', 'reject'])('isolates a new save from an old %s, including direct same-ID replacement', async outcome => {
    const t = mount()
    const old = pendingSave()
    const first = t.recommend('旧推荐')
    await t.recommend('重复点击')
    expect(submitRecommendation).toHaveBeenCalledTimes(1)
    t.question.value = { id: 'q_recent_anime' }
    const next = pendingSave()
    const second = t.recommend('新推荐')
    expect(submitRecommendation).toHaveBeenCalledTimes(2)
    if (outcome === 'resolve') old.resolve()
    else old.reject(new Error('late failure'))
    await first
    expect(t.state.value).toBe('sending')
    expect(t.continued).not.toHaveBeenCalled()
    next.resolve()
    await second
    expect(t.continued).toHaveBeenCalledExactlyOnceWith('新推荐', true)
    expect(t.state.value).toBe('idle')
    t.scope.stop()
  })

  it('does not resume after pet unmount or start a new save from a disposed handler', async () => {
    const t = mount()
    const old = pendingSave()
    const first = t.recommend('旧推荐')
    t.scope.stop()
    old.resolve()
    await first
    await t.recommend('迟到的事件')
    expect(t.continued).not.toHaveBeenCalled()
    expect(submitRecommendation).toHaveBeenCalledTimes(1)
  })
})
