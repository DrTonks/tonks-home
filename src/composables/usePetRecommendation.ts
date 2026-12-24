import { getCurrentScope, ref, watchSyncEffect } from 'vue'
import { recommendationCategoryForQuestion, submitRecommendation, type RecommendationCategory } from '@/api/recommendations'

export function usePetRecommendation(
  getQuestionId: () => string | undefined,
  getUserName: () => string | null,
  getCity: () => string | null,
  continueWithAnswer: (answer: string, recommended: boolean) => void,
) {
  const state = ref<'idle' | 'sending' | 'error'>('idle')
  const category = ref<RecommendationCategory | null>(null)
  const scope = getCurrentScope()
  let session = 0

  // Run synchronously on every question replacement, even when the same ID
  // is reopened before Vue's next render. The save can finish independently.
  watchSyncEffect(() => {
    category.value = recommendationCategoryForQuestion(getQuestionId())
    session++
    state.value = 'idle'
  })

  async function recommend(answer: string): Promise<void> {
    if (scope?.active === false || !category.value || state.value === 'sending') return
    const started = session
    const current = () => scope?.active !== false && session === started
    state.value = 'sending'
    try {
      const userName = getUserName()?.trim()
      const city = getCity()?.trim()
      await submitRecommendation({
        category: category.value,
        content: answer,
        ...(userName ? { user_name: userName } : {}),
        ...(city ? { city } : {}),
      })
    } catch (error) {
      if (!current()) return
      console.warn('[recommendations] submit failed', error)
      state.value = 'error'
      return
    }
    if (!current()) return
    state.value = 'idle'
    continueWithAnswer(answer, true)
  }

  return { category, state, recommend }
}
