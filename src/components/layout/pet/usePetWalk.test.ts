import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer } from 'vue'
import { createPetState, FRAMES, H, TURN_FRAME_PATH, W } from './state'
import { duration, LEAD_MS, STEP_MS, TURN_MS, type Pose } from './gait'
import { usePetPlacement } from './usePetPlacement'
import { usePetWalk } from './usePetWalk'

// Exercise actual Vue mount, synchronous watchers and scope disposal without
// a DOM. Record the poses sent to the painter, not a second copy of the gait.
const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const profile = vi.hoisted(() => vi.fn<(...args: [unknown, unknown, unknown, Pose]) => void>())
vi.mock('./drawWalk', () => ({ drawProfile: profile }))

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mountWalk(blocked = () => false) {
  const viewport = Object.assign(new EventTarget(), { innerWidth: 1600, innerHeight: 900 })
  const doc = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('window', viewport)
  vi.stubGlobal('document', doc)
  const decode = vi.fn(() => Promise.resolve())
  vi.stubGlobal('Image', class { decode = decode })

  let now = 0, id = 0
  const frames = new Map<number, FrameRequestCallback>()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  function frame(delta: number) {
    now += delta
    const callbacks = [...frames.values()]
    frames.clear()
    callbacks.forEach(fn => fn(now))
  }

  const pause = vi.fn(), resume = vi.fn(), report = vi.fn()
  const style = { translate: '' }
  const turn = vi.fn(), front = vi.fn()
  const ctx = {
    clearRect() {},
    drawImage(image: HTMLImageElement) {
      if (image.src === TURN_FRAME_PATH) turn()
      if (image.src === FRAMES.idle) front()
    },
  }
  let state!: ReturnType<typeof createPetState>
  let walk!: ReturnType<typeof usePetWalk>
  const app = host.createApp({
    setup() {
      state = createPetState()
      usePetPlacement(state.pos, W, H)
      walk = usePetWalk(state, blocked, pause, resume, report)
      walk.root.value = { style } as HTMLElement
      walk.canvas.value = { getContext: () => ctx } as unknown as HTMLCanvasElement
      return () => null
    },
  })
  app.mount({})
  let mounted = true
  function dispose() {
    if (mounted) app.unmount()
    mounted = false
  }
  unmount = dispose
  function resize(width: number) {
    viewport.innerWidth = width
    viewport.dispatchEvent(new Event('resize'))
  }
  function hide() {
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  const visibleX = () => state.pos.value.x + (parseFloat(style.translate) || 0)
  return { state, walk, frame, frames, turn, front, pause, resume, report,
    decode, resize, hide, dispose, visibleX }
}

const midStep = LEAD_MS + 1.5 * STEP_MS

describe('desktop pet walk lifecycle', () => {
  it.each(['grab', 'resize', 'hidden', 'unmount'] as const)(
    'does not revive a pending walk after %s', async event => {
      const { walk, state, decode, dispose, resize, hide, frames, pause, report } = mountWalk()
      let release!: () => void
      const waiting = new Promise<void>(resolve => { release = resolve })
      decode.mockReturnValue(waiting)
      const loading = walk.start()
      expect(walk.pending.value).toBe(true)
      const cancel = { grab: walk.stop, resize: () => resize(960), hidden: hide, unmount: dispose }
      cancel[event]()
      expect(walk.pending.value).toBe(false)
      release()
      await loading
      expect(state.walking.value).toBe(false)
      expect(frames.size).toBe(0)
      expect(pause).not.toHaveBeenCalled()
      expect(report).not.toHaveBeenCalled()
    },
  )

  it('ignores an obsolete decode failure after a fresh start', async () => {
    const { walk, state, frames, decode, pause, report } = mountWalk()
    let fail!: (reason: Error) => void
    decode.mockReturnValueOnce(new Promise<void>((_, reject) => { fail = reject }))
    const obsolete = walk.start()
    walk.stop()
    // Let the painter import finish while the first image is still pending.
    await vi.dynamicImportSettled()
    await walk.start()
    fail(new Error('cancelled image'))
    await obsolete
    expect(state.walking.value).toBe(true)
    expect(pause).toHaveBeenCalledOnce()
    expect(frames.size).toBe(1)
    expect(report).not.toHaveBeenCalled()
  })

  it('checks non-reactive activity again after decoding', async () => {
    let busy = false
    const { walk, state, pause, frames } = mountWalk(() => busy)
    const loading = walk.start()
    busy = true
    await loading
    expect(state.walking.value).toBe(false)
    expect(pause).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
  })

  it('clears the transform if hidden during the zero-distance lead-in', async () => {
    const { walk, state, frames, frame, hide } = mountWalk()
    const x = state.pos.value.x
    await walk.start()
    frame(LEAD_MS)
    expect(state.walking.value).toBe(true)
    hide()
    expect(state.walking.value).toBe(false)
    expect(walk.root.value!.style.translate).toBe('')
    expect(state.pos.value.x).toBe(x)
    expect(frames.size).toBe(0)
  })

  it('looks ahead before turning right from a left glance, then turns back after walking', async () => {
    const { walk, state, frame, turn, front, visibleX } = mountWalk()
    state.turnDirection.value = 'left'
    const x = visibleX()
    const count = walk.steps.value
    await walk.start()
    expect(front).toHaveBeenCalledOnce()
    frame(89)
    expect(turn).not.toHaveBeenCalled()
    frame(1)
    expect(turn).toHaveBeenCalledOnce()
    expect(profile).not.toHaveBeenCalled()
    expect(visibleX()).toBe(x)
    frame(LEAD_MS)
    expect(profile).toHaveBeenCalledOnce()
    frame(duration(count) - LEAD_MS - TURN_MS)
    expect(turn).toHaveBeenCalledTimes(2)
    const finalX = visibleX()
    expect(finalX).toBeGreaterThan(x)
    frame(TURN_MS)
    expect(state.walking.value).toBe(false)
    expect(visibleX()).toBeCloseTo(finalX)
  })

  it('does not start turning right if interrupted while facing front between frames', async () => {
    const { state, walk, frame, turn, front } = mountWalk()
    state.turnDirection.value = 'left'
    await walk.start()
    frame(85)
    expect(front).toHaveBeenCalledOnce()
    walk.stop()
    frame(16)
    expect(turn).not.toHaveBeenCalled()
    expect(state.walking.value).toBe(false)
  })

  it('finishes the step in place and turns through half profile before singing', async () => {
    const { state, walk, turn, frame, frames, visibleX, resume } = mountWalk()
    await walk.start()
    expect(turn).toHaveBeenCalledOnce()
    frame(midStep)
    const x = visibleX()
    expect(x).toBeGreaterThan(state.pos.value.x)
    const moving = profile.mock.calls.at(-1)![3]
    const lift = (pose: Pose) => pose.near.lift + pose.far.lift
    expect(lift(moving)).toBeGreaterThan(0)
    state.singingState.value = 'singing-1'
    expect(state.walking.value).toBe(true)
    frame(60)
    const lowering = profile.mock.calls.at(-1)![3]
    expect(lift(lowering)).toBeLessThan(lift(moving))
    expect(lift(lowering)).toBeGreaterThan(0)
    frame(70)
    expect(lift(profile.mock.calls.at(-1)![3])).toBeCloseTo(0)
    expect(turn).toHaveBeenCalledOnce()
    frame(40)
    expect(turn).toHaveBeenCalledTimes(2)
    expect(state.walking.value).toBe(true)
    frame(130)
    expect(state.walking.value).toBe(false)
    expect(state.singingState.value).toBe('singing-1')
    expect(visibleX()).toBeCloseTo(x)
    expect(resume).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
  })

  it('hands the visible position to the drag and never overwrites a later pointer move', async () => {
    const { state, walk, frame, visibleX } = mountWalk()
    await walk.start()
    frame(midStep)
    const grabX = visibleX()
    walk.stop()
    state.dragging.value = true
    expect(state.pos.value.x).toBeCloseTo(grabX)
    expect(visibleX()).toBeCloseTo(grabX)
    const moved = { x: grabX - 80, y: 160 }
    state.pos.value = moved
    frame(100)
    frame(200)
    expect(state.pos.value).toEqual(moved)
    expect(visibleX()).toBeCloseTo(moved.x)
    expect(state.walking.value).toBe(false)
  })

  it('limits travel to whole steps and skips loading when there is no space', async () => {
    const { state, walk, frame, decode, frames, resume } = mountWalk()
    state.pos.value.x = 1600 - W
    await walk.start()
    expect(decode).not.toHaveBeenCalled()
    state.pos.value.x -= 50
    const startX = state.pos.value.x
    expect(walk.steps.value).toBe(1)
    await walk.start()
    frame(duration(1))
    expect(state.pos.value.x).toBeGreaterThan(startX)
    expect(state.pos.value.x).toBeLessThanOrEqual(1600 - W)
    expect(walk.steps.value).toBe(0)
    expect(resume).toHaveBeenCalledOnce()
    expect(frames.size).toBe(0)
  })

  it('clamps on resize and detaches listeners and animation when unmounted', async () => {
    const { walk, state, frames, resize, frame, dispose, visibleX } = mountWalk()
    await walk.start()
    frame(midStep)
    resize(960)
    expect(state.walking.value).toBe(false)
    expect(visibleX()).toBe(960 - W)
    expect(walk.steps.value).toBe(0)
    expect(frames.size).toBe(0)
    resize(1600)
    await walk.start()
    frame(midStep)
    expect(frames.size).toBe(1)
    dispose()
    expect(frames.size).toBe(0)
    const x = visibleX(), steps = walk.steps.value
    resize(500)
    expect(visibleX()).toBe(x)
    expect(walk.steps.value).toBe(steps)
  })
})
