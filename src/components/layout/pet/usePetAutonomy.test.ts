import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, nextTick, ref } from 'vue'
import { usePetAutonomy, planAutoWalk } from './usePetAutonomy'
import { usePetTurn } from './usePetTurn'
import { createPetState, W } from './state'
import { stride, type AutoWalk, type usePetWalk } from './usePetWalk'

const env = { nextStrollAt: 0, nextInterludeAt: 0 }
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
  env.nextInterludeAt = 0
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
  const viewport = Object.assign(new EventTarget(), { innerWidth: 1500, innerHeight: 900, matchMedia: () => motion })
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
  let turn!: ReturnType<typeof usePetTurn>
  const app = host.createApp({
    setup() {
      state = createPetState()
      auto = usePetAutonomy(state, walk as unknown as ReturnType<typeof usePetWalk>,
        { interlude, canStartInterlude: () => !!interlude.value }, () => occupied.value)
      turn = usePetTurn(state, vi.fn(), auto.check, auto.pointerMoved)
      return () => null
    },
  })
  app.mount({})
  dispose = () => app.unmount()
  return { auto, state, start, motion, interlude, occupied, walk, turn, viewport }
}

describe('automatic walks', () => {
  it('keeps the cursor clear and stays inside both horizontal edges', () => {
    for (const x of [0, 180, 700, 1370]) {
      for (const cursor of [0, 350, 680, 1010, 1499]) {
        const plan = planAutoWalk('cursor', x, cursor, 1500)
        if (!plan) continue
        const ahead = x + stride * plan.direction * plan.count
        expect(ahead).toBeGreaterThanOrEqual(0)
        expect(ahead + W).toBeLessThanOrEqual(1500)
        expect(plan.direction === -1 ? ahead - cursor : cursor - ahead - W).toBeGreaterThanOrEqual(64)
      }
    }
    expect(planAutoWalk('cursor', 40, 240, 1500)).toBeNull()
  })

  it('times approaches from the glance and landing, then hands movement back to tracking', async () => {
    let tick!: () => void
    vi.stubGlobal('setInterval', (fn: () => void) => { tick = fn; return 1 })
    vi.stubGlobal('clearInterval', vi.fn())
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    const { turn, viewport, state, start, walk } = setup()
    const check = (now: number) => { vi.mocked(performance.now).mockReturnValue(now); tick() }
    turn.startMouseSystem()
    const move = () => viewport.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 120, clientY: 300 }))
    move()
    check(10000)
    expect(state.turnDirection.value).toBe('left')
    check(13000)
    expect(start).not.toHaveBeenCalled()
    check(13500)
    expect(start).toHaveBeenCalledOnce()
    state.walking.value = true
    await nextTick()
    check(15300)
    state.walking.value = false
    await nextTick()
    check(18500)
    expect(start).toHaveBeenCalledOnce()
    check(19000)
    expect(start).toHaveBeenCalledTimes(2)
    walk.automatic.value = start.mock.calls[1][0]
    move()
    expect(walk.stop).toHaveBeenCalledOnce()
    expect(state.tracking.value).toBe(true)
    expect(state.t.turnOneShot).toBeNull()
    check(24000)
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('offers the thought cue only with enough space and no conflicting activity', () => {
    const { state, auto, occupied, motion } = setup()
    state.t.turnOneShot = vi.fn()
    state.turnDirection.value = 'left'
    Object.assign(state.c, { hasPointer: true, mouseX: state.pos.value.x - 100, mouseY: state.pos.value.y + W / 2 })
    expect(auto.canApproach()).toBe(false)
    state.c.mouseX = 50
    expect(auto.canApproach()).toBe(true)
    occupied.value = true
    expect(auto.canApproach()).toBe(false)
    occupied.value = false
    motion.matches = true
    expect(auto.canApproach()).toBe(false)
    motion.matches = false
    music.isPlaying = true
    expect(auto.canApproach()).toBe(false)
  })

  it('repeats only during a stationary glance and stops at a safe distance', () => {
    const { state, auto, start } = setup()
    Object.assign(state.c, { hasPointer: true, mouseX: 150, mouseY: state.pos.value.y, mouseLastMove: 0 })
    state.t.turnOneShot = vi.fn()
    state.turnDirection.value = 'left'
    env.nextStrollAt = 180000
    expect(auto.check(13000, false)).toBe(false)
    expect(auto.check(14000, false, true)).toBe(true)
    expect(start.mock.calls[0][0]).toMatchObject({ direction: -1, kind: 'cursor', count: 2 })
    expect(auto.check(19000, false, true)).toBe(true)
    state.pos.value.x = 230
    expect(auto.check(24000, false, true)).toBe(false)
    state.t.turnOneShot = null
    expect(start.mock.calls[0][0].valid()).toBe(false)
    expect(auto.check(29000, true, true)).toBe(false)
  })

  it('reserves the pointer column even when an idle stroll will change height', () => {
    const { state, auto, start } = setup()
    state.pos.value = { x: 500, y: 400 }
    Object.assign(state.c, { hasPointer: true, mouseX: 700, mouseY: 100 })
    expect(auto.check(75000, false)).toBe(true)
    expect(start.mock.calls[0][0].direction).toBe(-1)
  })

  it('keeps climbing after running out of horizontal steps without entering the pointer margin', () => {
    const { state, auto } = setup()
    state.pos.value = { x: 576, y: 300 }
    Object.assign(state.c, { hasPointer: true, mouseX: 800, mouseY: 10 })
    state.t.turnOneShot = vi.fn()
    state.turnDirection.value = 'right'
    expect(auto.canApproach()).toBe(true)
    state.c.mouseX = 760
    expect(auto.canApproach()).toBe(false)
    state.c.mouseX = 800
    state.c.mouseY = 400
    expect(auto.canApproach()).toBe(false)
  })

  it('uses manual routes for idle walks, but keeps the music window short', () => {
    const { state, auto, start, interlude } = setup()
    state.pos.value.x = 600
    expect(auto.check(75000, false)).toBe(true)
    expect(start.mock.calls[0][0].next).toMatchObject({ direction: -1, count: 2 })
    state.singingState.value = 'singing-1'
    music.isPlaying = true
    interlude.value = 'track:210'
    const deadline = env.nextStrollAt
    expect(deadline - 75000).toBeGreaterThanOrEqual(48000)
    expect(deadline - 75000).toBeLessThanOrEqual(70000)
    expect(auto.check(80000, false)).toBe(true)
    expect(env.nextStrollAt).toBe(deadline)
    const retry = env.nextInterludeAt
    expect(retry - 80000).toBeGreaterThanOrEqual(6500)
    expect(retry - 80000).toBeLessThanOrEqual(9000)
    expect(auto.check(retry - 1, false)).toBe(false)
    expect(auto.check(retry, false)).toBe(true)
    expect(start.mock.calls[2][0]).toMatchObject({ kind: 'interlude', count: 2 })
    expect(start.mock.calls[1][0].next).toBeUndefined()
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

  it('first offers a spontaneous stroll at twenty seconds', () => {
    const { auto, start } = setup()
    expect(auto.check(19999, false)).toBe(false)
    expect(auto.check(20000, false)).toBe(true)
    expect(start.mock.calls[0][0].kind).toBe('idle')
  })

  it('waits for gestures, blinking and other actions before strolling', () => {
    const { state, auto, motion, occupied, start } = setup()
    expect(auto.check(19999, false)).toBe(false)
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

  it('retries a skipped stroll during gaze cooldown but stops before sleep', () => {
    const { auto, start } = setup()
    vi.mocked(Math.random).mockReturnValueOnce(0).mockReturnValueOnce(.9)
    expect(auto.check(20000, true)).toBe(false)
    expect(auto.check(57999, true)).toBe(false)
    expect(auto.check(58000, true)).toBe(true)
    expect(auto.check(110000, false)).toBe(false)
    expect(start).toHaveBeenCalledOnce()
  })
})
