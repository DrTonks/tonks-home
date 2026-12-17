import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref } from 'vue'
import { FRAMES, TURN_FRAME_PATH, type PetState } from './state'
import { useWakeGlance } from './useWakeGlance'

function setup(roll: number) {
  vi.useFakeTimers()
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('window', new EventTarget())
  vi.spyOn(Math, 'random').mockReturnValue(roll)
  const scope = effectScope()
  const state = {
    pos: ref({ x: 400, y: 200 }), mood: ref('idle'), turnDirection: ref(null),
    showFrame: ref(FRAMES.idle), singingState: ref(null), walking: ref(false),
    t: { blinking: false }, c: { mouseLastMove: 0 },
  } as unknown as PetState
  const busy = ref(false)
  const walk = { pending: ref(false), busy: computed(() => busy.value), summon: vi.fn() }
  const resume = vi.fn()
  const glance = scope.run(() => useWakeGlance(state, walk, () => false, resume))!
  return { glance, walk, state, busy, resume, scope }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('waking glance', () => {
  it('looks first, then walks to the latest point, keeping the pose during cold loading', async () => {
    const { glance, state, walk, scope } = setup(.8)
    walk.summon.mockImplementation(() => { walk.pending.value = true })
    glance.look(100, 550)
    expect(state.turnDirection.value).toBe('left')
    vi.advanceTimersByTime(320)
    glance.look(900, 40)
    expect(state.turnDirection.value).toBe('right')
    vi.advanceTimersByTime(450)
    expect(walk.summon).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(walk.summon).toHaveBeenCalledExactlyOnceWith({ x: 900, y: 40 })
    expect(state.showFrame.value).toBe(TURN_FRAME_PATH)
    glance.look(300, 70)
    expect(walk.summon).toHaveBeenLastCalledWith({ x: 300, y: 70 })
    walk.pending.value = false
    await nextTick()
    expect(glance.active.value).toBe(false)
    scope.stop()
  })

  it('rolls once per wake and turns back without moving when grumpy', () => {
    const { glance, state, walk, scope, resume } = setup(.1)
    glance.look(900, 50)
    glance.look(50, 80)
    expect(Math.random).toHaveBeenCalledTimes(1)
    expect(glance.angry.value).toBe(true)
    vi.advanceTimersByTime(1200)
    expect(glance.angry.value).toBe(false)
    expect(walk.summon).not.toHaveBeenCalled()
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(resume).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it.each(['busy', 'hidden', 'resize', 'unmount'])('cancels delayed movement on %s', interruption => {
    const { glance, walk, busy, scope } = setup(.6)
    glance.look(50, 100)
    if (interruption === 'busy') busy.value = true
    if (interruption === 'hidden') document.dispatchEvent(new Event('visibilitychange'))
    if (interruption === 'resize') window.dispatchEvent(new Event('resize'))
    if (interruption === 'unmount') scope.stop()
    vi.advanceTimersByTime(2000)
    expect(glance.active.value).toBe(false)
    expect(walk.summon).not.toHaveBeenCalled()
    scope.stop()
  })
})
