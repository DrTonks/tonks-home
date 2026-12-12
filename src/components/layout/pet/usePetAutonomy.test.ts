import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, ref } from 'vue'
import { usePetAutonomy, planShortWalk, WALK_COOLDOWN } from './usePetAutonomy'
import { createPetState, W } from './state'
import { stride, type AutoWalk, type usePetWalk } from './usePetWalk'

const env = { nextStrollAt: 0 }
const music = { isPlaying: false }
vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => env }))
vi.mock('@/stores/music', () => ({ useMusicStore: () => music }))

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
let dispose: () => void
beforeEach(() => {
  env.nextStrollAt = 0
  music.isPlaying = false
  vi.spyOn(performance, 'now').mockReturnValue(0)
  vi.spyOn(Math, 'random').mockReturnValue(.2)
})
afterEach(() => {
  dispose?.()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup() {
  const motion = Object.assign(new EventTarget(), { matches: false })
  const viewport = Object.assign(new EventTarget(), { innerWidth: 1500, matchMedia: () => motion })
  vi.stubGlobal('window', viewport)
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true, querySelector: () => null,
  }))
  let state!: ReturnType<typeof createPetState>
  const interlude = ref<string | null>(null)
  const start = vi.fn<(a: AutoWalk) => void>()
  const walk = { start, pending: ref(false), automatic: ref(), stop: vi.fn() }
  const occupied = ref(false)
  let auto!: ReturnType<typeof usePetAutonomy>
  const app = host.createApp({
    setup() {
      state = createPetState()
      auto = usePetAutonomy(state, walk as unknown as ReturnType<typeof usePetWalk>,
        { interlude, canStartInterlude: () => !!interlude.value }, () => occupied.value)
      return () => null
    },
  })
  app.mount({})
  dispose = () => app.unmount()
  return { auto, state, start, motion, interlude, occupied, walk }
}

describe('automatic walks', () => {
  it('keeps the cursor clear and stays inside both horizontal edges', () => {
    for (const x of [0, 180, 700, 1370]) {
      for (const cursor of [0, 350, 680, 1010, 1499]) {
        const plan = planShortWalk('cursor', x, cursor, 1500)
        if (!plan) continue
        const ahead = x + stride * plan.direction * plan.count
        expect(ahead).toBeGreaterThanOrEqual(0)
        expect(ahead + W).toBeLessThanOrEqual(1500)
        expect(plan.direction === -1 ? ahead - cursor : cursor - ahead - W).toBeGreaterThanOrEqual(64)
      }
    }
    expect(planShortWalk('cursor', 40, 240, 1500)).toBeNull()
  })

  it('approaches only during the cooldown, then shares the interval with musical walks', () => {
    const { state, auto, start, interlude } = setup()
    Object.assign(state.c, { mouseLastMove: 6000, lastTrackingEnd: 10000, hasPointer: true, mouseX: 150 })
    expect(auto.check(20000, true)).toBe(false)
    expect(auto.check(21000, true)).toBe(true)
    expect(start.mock.calls[0][0]).toMatchObject({ direction: -1, kind: 'cursor' })
    state.singingState.value = 'singing-1'
    music.isPlaying = true
    interlude.value = 'track:210'
    expect(auto.check(21000 + WALK_COOLDOWN - 1, false)).toBe(false)
    expect(auto.check(21000 + WALK_COOLDOWN, false)).toBe(true)
    interlude.value = null
    expect(start.mock.calls[1][0].valid()).toBe(false)
  })

  it('does not use the player x-coordinate as an obstacle if it is below the pet', () => {
    const { state, auto, start, interlude } = setup()
    Object.assign(state.c, { hasPointer: true, mouseX: 1317, mouseY: 660 })
    music.isPlaying = true
    state.singingState.value = 'singing-3'
    interlude.value = 'a:195'
    expect(auto.check(34000, false)).toBe(true)
    expect(start.mock.calls[0][0].kind).toBe('interlude')
  })

  it('allows only one idle chance, waiting for gestures, blinking and other actions', () => {
    const { state, auto, motion, occupied, start } = setup()
    expect(auto.check(64000, false)).toBe(false)
    motion.matches = true
    expect(auto.check(71000, false)).toBe(false)
    motion.matches = false
    occupied.value = true
    expect(auto.check(72000, false)).toBe(false)
    occupied.value = false
    state.t.blinking = true
    expect(auto.check(73000, false)).toBe(false)
    state.t.blinking = false
    state.action.value = 'bounce'
    expect(auto.check(74000, false)).toBe(false)
    state.action.value = 'idle'
    expect(auto.check(75000, false)).toBe(true)
    expect(start.mock.calls[0][0].kind).toBe('idle')
    env.nextStrollAt = 0
    expect(auto.check(78000, false)).toBe(false)
  })
})
