import { effectScope, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { usePetQuestions } from './usePetQuestions'
import { usePetMemory } from './usePetMemory'

const env = { isQuestionActive: false }
vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => env }))
vi.mock('@/stores/music', () => ({ useMusicStore: () => ({ isEmpty: true }) }))
vi.mock('@/stores/theme', () => ({ useThemeStore: () => ({ isDark: false }) }))
vi.mock('./useWeatherVisitor', () => ({ useWeatherVisitor: () => ({ getLocationData: () => null }) }))

it('dismisses an existing cloud on sleep and counts cooldown from wake, not sleep', () => {
  vi.useFakeTimers()
  const scope = effectScope()
  const asleep = ref(false)
  try {
    const questions = scope.run(() => usePetQuestions(() => asleep.value))!
    const memory = usePetMemory()
    expect(questions.pickQuestion()).toBeTruthy()
    questions.isActive.value = env.isQuestionActive = true
    asleep.value = true
    expect(questions.currentQuestion.value).toBeNull()
    expect(questions.isActive.value).toBe(false)
    expect(env.isQuestionActive).toBe(false)
    vi.advanceTimersByTime(30 * 60_000)
    expect(questions.canAskNow()).toBe(false)
    asleep.value = false
    expect(memory.lastQuestionAt.value).toBe(new Date().toISOString())
    vi.advanceTimersByTime(14 * 60_000)
    expect(questions.canAskNow()).toBe(false)
    vi.advanceTimersByTime(2 * 60_000)
    expect(questions.canAskNow()).toBe(true)
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})
