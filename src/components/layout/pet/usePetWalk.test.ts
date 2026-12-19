import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer } from 'vue'
import { createPetState, FRAMES, H, W } from './state'
import { CROSS_MS, duration, LEAD_MS, STEP_MS, TURN_MS, type Pose } from './gait'
import { usePetPlacement } from './usePetPlacement'
import { stride, usePetWalk } from './usePetWalk'

// Exercise actual Vue mount, synchronous watchers and scope disposal without
// a DOM. Record the poses sent to the painter, not a second copy of the gait.
const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const profile = vi.hoisted(() => vi.fn<(...args: [unknown, unknown, unknown, Pose, unknown, number]) => void>())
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
  const front = vi.fn()
  const mirror = vi.fn()
  const ctx = {
    save() {}, restore() {}, translate() {}, scale: mirror,
    clearRect() {},
    drawImage(image: HTMLImageElement) {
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
  // Stable, uninterrupted rightward route unless the test chooses otherwise.
  const random = vi.spyOn(Math, 'random').mockReturnValue(.49)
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
  return { state, walk, frame, frames, mirror, random, front, pause, resume, report,
    decode, resize, hide, dispose, visibleX }
}

const midStep = LEAD_MS + 1.5 * STEP_MS

describe('desktop pet walk lifecycle', () => {
  it('walks to the side and reverses into a hop without resuming between legs', async () => {
    const { state, walk, frame, visibleX, pause, resume } = mountWalk()
    const target = { x: 490, y: 120 }
    const arrive = vi.fn()
    state.pos.value = { x: 620, y: 480 }
    await walk.start({ kind: 'panel', target, via: { x: 310, y: 480 }, hop: true, valid: () => true, arrive })
    frame(5000)
    expect(visibleX()).toBeCloseTo(310)
    expect(state.walking.value).toBe(true)
    expect(resume).not.toHaveBeenCalled()
    expect(arrive).not.toHaveBeenCalled()
    frame(900)
    expect(visibleX()).toBeGreaterThan(310)
    frame(8000)
    expect(arrive).toHaveBeenCalledOnce()
    expect(pause).toHaveBeenCalledOnce()
    expect(resume).toHaveBeenCalledOnce()
    expect(state.pos.value).toEqual(target)
  })

  it('lands on the exact dialog origin before sitting and never sits after interruption', async () => {
    const { state, walk, frame } = mountWalk()
    const target = { x: 490, y: 120 }
    const arrive = vi.fn()
    state.pos.value = { x: 620, y: 480 }
    await walk.start({ kind: 'panel', target, valid: () => true, arrive })
    frame(310)
    expect(state.walking.value).toBe(true)
    expect(arrive).not.toHaveBeenCalled()
    frame(8000)
    expect(arrive).toHaveBeenCalledOnce()
    expect(state.pos.value).toEqual(target)
    await walk.start({ kind: 'panel', target: { x: 190, y: 470 }, valid: () => true, arrive })
    frame(340)
    walk.stop()
    frame(1000)
    expect(arrive).toHaveBeenCalledOnce()
  })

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
    const { walk, state, frame, front, visibleX } = mountWalk()
    state.turnDirection.value = 'left'
    const x = visibleX()
    const count = 3 // initial position has 100px on the right
    await walk.start()
    const angle = () => profile.mock.calls.at(-1)![5]
    expect(angle()).toBe(-1)
    frame(TURN_MS / 2)
    expect(angle()).toBe(-.5)
    frame(TURN_MS / 2)
    expect(front).toHaveBeenCalledOnce()
    frame(CROSS_MS - TURN_MS + TURN_MS / 2)
    expect(angle()).toBe(.5)
    frame(TURN_MS / 2)
    expect(angle()).toBe(1)
    expect(visibleX()).toBe(x)
    frame(LEAD_MS - TURN_MS)
    expect(profile.mock.calls.at(-1)![3].lean).toBeGreaterThan(0)
    frame(duration(count) - LEAD_MS - TURN_MS)
    expect(profile.mock.calls.at(-1)![3]).toEqual(profile.mock.calls[0]![3])
    const finalX = visibleX()
    expect(finalX).toBeGreaterThan(x)
    frame(TURN_MS)
    expect(state.walking.value).toBe(false)
    expect(visibleX()).toBeCloseTo(finalX)
  })

  it('lands at the target even if the browser skips all the moving frames', async () => {
    const { walk, frame, visibleX } = mountWalk()
    const x = visibleX()
    await walk.start()
    frame(duration(3) - TURN_MS)
    expect(visibleX()).toBeCloseTo(x + 3 * stride)
    frame(TURN_MS)
    expect(visibleX()).toBeCloseTo(x + 3 * stride)
  })

  it('keeps its drawing cadence on fast displays and skips the stationary holds', async () => {
    const { walk, frame } = mountWalk()
    await walk.start()
    frame(LEAD_MS)
    expect(profile).toHaveBeenCalledOnce()
    const before = profile.mock.calls.length
    for (let i = 0; i < 90; i++) frame(1000 / 90)
    expect(profile.mock.calls.length - before).toBe(60)
  })

  it('does not start turning right if interrupted while facing front between frames', async () => {
    const { state, walk, frame, front } = mountWalk()
    state.turnDirection.value = 'left'
    await walk.start()
    frame(TURN_MS)
    expect(front).toHaveBeenCalledOnce()
    walk.stop()
    frame(16)
    expect(profile).toHaveBeenCalledOnce()
    expect(state.walking.value).toBe(false)
  })

  it('finishes the step in place and turns through half profile before singing', async () => {
    const { state, walk, frame, frames, visibleX, resume } = mountWalk()
    await walk.start()
    frame(TURN_MS)
    expect(profile).toHaveBeenCalledOnce()
    frame(midStep - TURN_MS)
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
    frame(60)
    expect(profile.mock.calls.at(-1)![5]).toBe(.5)
    expect(profile.mock.calls.at(-1)![3]).toEqual(profile.mock.calls[0]![3])
    expect(state.walking.value).toBe(true)
    frame(110)
    expect(state.walking.value).toBe(false)
    expect(state.singingState.value).toBe('singing-1')
    expect(visibleX()).toBeCloseTo(x)
    expect(resume).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
  })

  it('finishes the interrupted walk canvas before a fast drop switches to seated legs', async () => {
    const { state, walk, frame, visibleX } = mountWalk()
    await walk.start()
    frame(midStep)
    walk.stop()
    state.dragging.value = true
    frame(40)
    expect(state.walking.value).toBe(true)
    const drop = { x: visibleX() - 30, y: 270 }
    state.pos.value = drop
    state.dragging.value = false
    walk.finishForSeat()
    expect(state.walking.value).toBe(false)
    state.seated.value = true
    frame(300)
    expect(state.pos.value).toEqual(drop)
    expect(state.walking.value).toBe(false)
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

  it('walks away from the right edge and never decodes if neither side fits', async () => {
    const { state, walk, frame, decode, frames, resume, resize, mirror } = mountWalk()
    resize(W + 10)
    await walk.start()
    expect(decode).not.toHaveBeenCalled()
    resize(1600)
    state.pos.value.x = 1600 - W
    expect(walk.steps.value).toBe(7)
    await walk.start()
    frame(TURN_MS)
    expect(mirror).toHaveBeenCalledWith(-1, 1)
    frame(duration(5) - TURN_MS)
    expect(state.pos.value.x).toBeCloseTo(1600 - W - 5 * stride)
    expect(resume).toHaveBeenCalledOnce()
    expect(frames.size).toBe(0)
  })

  it.each(['grab', 'hide', 'resize', 'sing', 'unmount', 'continue'] as const)(
    'pauses to look at the cursor with both feet planted, then handles %s', async action => {
      const { state, walk, frame, frames, random, visibleX, front, resize, hide, dispose } = mountWalk()
      state.pos.value.x = 600
      // Right two, pause, then reverse two.
      random.mockReturnValue(0)
      await walk.start()
      state.c.hasPointer = true
      state.c.mouseX = 200
      frame(duration(2))
      expect(visibleX()).toBeCloseTo(600 + 2 * stride)
      expect(front).toHaveBeenCalledOnce() // initial front pose
      frame(TURN_MS)
      expect(front).toHaveBeenCalledTimes(2) // through front when reversing
      frame(CROSS_MS)
      expect(profile.mock.calls.at(-1)![5]).toBe(-.5)
      const stopped = visibleX()
      if (action === 'continue') {
        const paints = profile.mock.calls.length
        for (let i = 0; i < 9; i++) frame(50)
        expect(profile).toHaveBeenCalledTimes(paints)
        frame(350)
        frame(midStep)
        expect(visibleX()).toBeLessThan(stopped)
        frame(duration(2))
        expect(visibleX()).toBeCloseTo(600)
      } else {
        if (action === 'hide') hide()
        if (action === 'resize') resize(1350)
        if (action === 'unmount') dispose()
        if (action === 'sing') state.singingState.value = 'singing-1'
        if (action === 'grab') walk.stop()
        frame(1500)
        expect(visibleX()).toBeCloseTo(stopped)
      }
      expect(state.walking.value).toBe(false)
      expect(frames.size).toBe(0)
    },
  )

  it('relaxes into half profile even with the cursor ahead and follows one sustained crossing', async () => {
    const { state, walk, frame, random, visibleX, front } = mountWalk()
    state.pos.value.x = 600
    state.c.hasPointer = true
    state.c.mouseY = state.pos.value.y + H / 2
    state.c.mouseX = 1200
    random.mockReturnValue(0)
    await walk.start()
    const yaw = () => profile.mock.calls.at(-1)![5]
    frame(duration(2))
    const x = visibleX()
    frame(TURN_MS)
    expect(yaw()).toBe(.5)
    state.c.mouseX = 100
    frame(220)
    frame(80)
    expect(yaw()).toBe(.5)
    frame(60)
    frame(TURN_MS)
    expect(front).toHaveBeenCalledTimes(2)
    frame(CROSS_MS)
    expect(yaw()).toBe(-.5)
    state.c.mouseY = state.pos.value.y + H / 2
    state.c.mouseX = 1200
    frame(50)
    frame(190)
    expect(yaw()).toBe(-.5)
    expect(visibleX()).toBeCloseTo(x)
    frame(80)
    frame(midStep)
    expect(visibleX()).toBeLessThan(x)
  })

  it('ignores a fleeting crossing and turns through front before walking back', async () => {
    const { state, walk, frame, random, visibleX, front } = mountWalk()
    state.pos.value.x = 600
    state.c.hasPointer = true
    state.c.mouseY = state.pos.value.y + H / 2
    state.c.mouseX = 1200
    random.mockReturnValue(0)
    await walk.start()
    frame(duration(2))
    const x = visibleX()
    state.c.mouseX = 100
    frame(350)
    state.c.mouseY = state.pos.value.y + H / 2
    state.c.mouseX = 1200
    frame(85)
    frame(645)
    expect(profile.mock.calls.at(-1)![5]).toBe(.5)
    frame(TURN_MS)
    expect(front).toHaveBeenCalledTimes(2)
    expect(visibleX()).toBeCloseTo(x)
    frame(CROSS_MS)
    expect(profile.mock.calls.at(-1)![5]).toBe(-1)
    frame(midStep)
    expect(visibleX()).toBeLessThan(x)
  })

  it('keeps the standing glance between cursor steps and never flashes front', async () => {
    const { state, walk, frame, visibleX, front, resume } = mountWalk()
    const x = visibleX()
    state.turnDirection.value = 'left'
    await walk.start({ kind: 'cursor', direction: -1, count: 2, valid: () => true })
    frame(midStep)
    frame(duration(2) - midStep - 10)
    frame(10)
    expect(visibleX()).toBeCloseTo(x - 2 * stride)
    expect(front).not.toHaveBeenCalled()
    expect(resume).not.toHaveBeenCalled()
    expect(state.walking.value).toBe(false)
  })

  it('unwinds only the visible angle when interrupted during a turn', async () => {
    const { walk, frame, visibleX, state } = mountWalk()
    const x = visibleX()
    await walk.start()
    frame(TURN_MS / 2)
    expect(profile.mock.calls.at(-1)![5]).toBe(.5)
    walk.stop()
    frame(55)
    expect(profile.mock.calls.at(-1)![5]).toBeLessThan(.5)
    frame(50)
    expect(state.walking.value).toBe(false)
    expect(visibleX()).toBe(x)
  })

  it('does not move back to the first stop when the second leg is interrupted', async () => {
    const { state, walk, frame, random, visibleX } = mountWalk()
    state.pos.value.x = 600
    random.mockReturnValue(0)
    await walk.start()
    frame(duration(2))
    frame(1100)
    frame(midStep + 110)
    const x = visibleX()
    expect(x).toBeGreaterThan(600)
    expect(x).toBeLessThan(600 + 2 * stride)
    walk.stop()
    frame(250)
    expect(visibleX()).toBeCloseTo(x)
  })

  it.each([960, 1480])('clamps the visible leftward position once when shrinking to %i', async width => {
    const { walk, state, resize, frame, random, visibleX } = mountWalk()
    state.pos.value.x = 1370
    random.mockReturnValue(.95)
    await walk.start()
    frame(midStep)
    const before = visibleX()
    expect(before).toBeLessThan(1370)
    resize(width)
    expect(visibleX()).toBeCloseTo(Math.min(before, width - W))
    expect(walk.offsetX()).toBe(0)
    expect(state.walking.value).toBe(false)
  })

  it('clamps on resize and detaches listeners and animation when unmounted', async () => {
    const { walk, state, frames, resize, frame, dispose, visibleX } = mountWalk()
    await walk.start()
    frame(midStep)
    resize(960)
    expect(state.walking.value).toBe(false)
    expect(visibleX()).toBe(960 - W)
    expect(walk.steps.value).toBe(7)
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

describe('summoning a moving pet', () => {
  it('uses the last call made in flight and lands before turning', async () => {
    const { state, walk, frame, frames, visibleX } = mountWalk()
    state.pos.value = { x: 420, y: 550 }
    walk.summon({ x: 1450, y: 40 })
    await vi.dynamicImportSettled()
    frame(400)
    const x = visibleX()
    expect(walk.offsetY()).toBeLessThan(0)
    walk.summon({ x: 950, y: 375 })
    walk.summon({ x: 100, y: 770 })
    frame(50)
    expect(visibleX()).toBeGreaterThan(x)
    frame(550)
    expect(visibleX()).toBeCloseTo(496)
    frame(10000)
    expect(state.pos.value).toEqual({ x: 114, y: 672.5 })
    expect(frames.size).toBe(0)
  })

  it('brakes on foot before changing direction', async () => {
    const { state, walk, frame, visibleX } = mountWalk()
    state.pos.value = { x: 420, y: 300 }
    walk.summon({ x: 1450, y: 330 })
    await vi.dynamicImportSettled()
    frame(900)
    const x = visibleX()
    expect(x).toBeGreaterThan(420)
    walk.summon({ x: 200, y: 300 })
    frame(16)
    frame(120)
    expect(visibleX()).toBeCloseTo(x)
    frame(10000)
    expect(state.pos.value).toEqual({ x: 214, y: 300 })
  })

  it('keeps a double-click during automatic stop and cancels on hide', async () => {
    const { state, walk, frame, hide, frames } = mountWalk()
    state.pos.value = { x: 420, y: 400 }
    await walk.start({ kind: 'idle', direction: 1, count: 3, valid: () => true })
    frame(370)
    walk.stop()
    frame(130)
    walk.summon({ x: 1200, y: 710 })
    expect(walk.automatic.value).toBeUndefined()
    frame(200)
    frame(12000)
    expect(state.pos.value).toEqual({ x: 1056, y: 612.5 })
    walk.summon({ x: 100, y: 50 })
    frame(430)
    hide()
    expect(walk.offsetY()).toBe(0)
    expect(frames.size).toBe(0)
  })
})

it('preserves the pause and return leg after a change of height', async () => {
  const { state, frame, walk, visibleX } = mountWalk()
  vi.mocked(Math.random).mockReturnValue(.1)
  state.pos.value = { x: 400, y: 80 }
  Object.assign(state.c, { hasPointer: true, mouseX: 1100, mouseY: 740 })
  await walk.start({ kind: 'idle', direction: 1, count: 4,
    next: { direction: -1, count: 2, wait: 1200 }, valid: () => true })
  frame(4000)
  expect(visibleX()).toBeCloseTo(400 + 4 * stride)
  frame(1200)
  frame(4000)
  expect(state.pos.value.x).toBeCloseTo(400 + 2 * stride)
  expect(state.pos.value.y).toBeCloseTo(80 + 104)
  expect(state.walking.value).toBe(false)
})
