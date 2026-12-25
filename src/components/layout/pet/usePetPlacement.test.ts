import { createRenderer, nextTick, ref, shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { duetEntrance, usePetPlacement } from './usePetPlacement'
import { LIVE2D_H, LIVE2D_W } from './live2d/useLive2DModel'
import { W, H } from './state'

afterEach(() => vi.unstubAllGlobals())

it('leaves the resident untouched and gives the two smaller pets separate hit areas on short screens', () => {
  for (const width of [769, 1024, 1280]) {
    const height = 360
    for (const center of [{ x: 170, y: 200 }, { x: width - 170, y: 200 }]) {
      for (const resident of ['static', 'live2d', 'nichika'] as const) {
        const { priestess, live2d, nichikaRight } = duetEntrance(resident, center, width, height)
        expect(!priestess).toBe(resident === 'static')
        expect(!live2d).toBe(resident === 'live2d')
        expect(nichikaRight).toBe(center.x < width / 2)
        const p = priestess?.x ?? center.x - W / 2
        const u = live2d?.x ?? center.x - LIVE2D_W / 2
        expect(p + W <= u || u + LIVE2D_W <= p).toBe(true)
        expect(Math.min(p, u)).toBeGreaterThanOrEqual(0)
        expect(Math.max(p + W, u + LIVE2D_W)).toBeLessThanOrEqual(width)
      }
    }
  }
})

it('preserves the lower arrival spot when there is room to stack the performers', () => {
  const { priestess, live2d } = duetEntrance('live2d', { x: 810, y: 290 }, 1440, 900)
  expect(live2d).toBeUndefined()
  expect(priestess).toEqual({ x: Math.round(1440 * .56 - W / 2), y: 900 - H - 48 })
})

const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})

it.each([true, false])('restores the latest placement after the library and delete dialogs close, drag=%s', async drag => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 1440, innerHeight: 900 }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const library = { offsetWidth: 950, offsetHeight: 660 } as HTMLElement
  const confirmation = { offsetWidth: 384, offsetHeight: 310 } as HTMLElement
  const panel = shallowRef<HTMLElement | null>(null)
  const initial = { x: 1130, y: 150 }
  const picked = { x: 450, y: 300 }
  const pos = ref(initial)
  let placement!: ReturnType<typeof usePetPlacement>
  const app = host.createApp({
    setup() {
      placement = usePetPlacement(pos, LIVE2D_W, LIVE2D_H, () => panel.value)
      return () => null
    },
  })
  app.mount({})
  try {
    panel.value = library
    await nextTick()
    expect(placement.fit.value.scale).toBeLessThan(1)
    if (drag) pos.value = picked
    panel.value = confirmation
    await nextTick()
    if (drag) expect(pos.value).not.toEqual(picked)
    panel.value = library
    await nextTick()
    panel.value = null
    await nextTick()
    expect(pos.value).toEqual(drag ? picked : initial)
    expect(placement.fit.value.scale).toBe(1)
  } finally { app.unmount() }
})
