import { computed, onMounted, onScopeDispose, ref, watch, type Ref } from 'vue'
import type { PetType } from '@/stores/petEnv'
import { LIVE2D_W, LIVE2D_H } from './live2d/useLive2DModel'
import { W, H } from './state'

type Position = { x: number; y: number }

// Reserve one side for Nichika. Keep the lower corners clear for the
// calendar and player, and never pass entry coordinates to the resident.
export function duetEntrance(resident: PetType, center: Position, vw: number, vh: number) {
  const nichikaRight = center.x < vw / 2
  const left = resident === 'nichika' ? !nichikaRight : nichikaRight
  const low = center.y <= vh / 2
  const lowerX = (width: number) => Math.round(vw * (left ? .44 : .56) - width / 2)
  const priestess = resident === 'live2d' && low
    ? { x: lowerX(W), y: Math.max(0, vh - H - 48) }
    : { x: left ? 100 : vw - W - 100, y: Math.min(80, Math.max(0, vh - H)) }
  const live2d = resident === 'nichika' || low
    ? { x: lowerX(LIVE2D_W), y: Math.max(0, vh - LIVE2D_H - 8) }
    : { x: left ? 30 : vw - LIVE2D_W - 30, y: Math.min(150, Math.max(0, vh - LIVE2D_H)) }

  // On short screens the two smaller pets may not fit vertically.
  // Shift only the arriving guest, accounting for U's 5vh lift.
  const p = resident === 'static' ? center : { x: priestess.x + W / 2, y: priestess.y + H / 2 }
  const u = resident === 'live2d' ? center : { x: live2d.x + LIVE2D_W / 2, y: live2d.y + LIVE2D_H / 2 }
  const gap = (W + LIVE2D_W) / 2 + 12
  if (Math.abs(p.x - u.x) < gap && Math.abs(p.y - u.y + vh * .05) < (H + LIVE2D_H) / 2) {
    const beside = (x: number) => x + (x < vw / 2 ? gap : -gap)
    if (resident === 'live2d') priestess.x = beside(u.x) - W / 2
    else live2d.x = beside(p.x) - LIVE2D_W / 2
  }
  return {
    nichikaRight,
    priestess: resident === 'static' ? undefined : priestess,
    live2d: resident === 'live2d' ? undefined : live2d,
  }
}

export function clampPetPosition(x: number, y: number, width: number, height: number): Position {
  return {
    x: Math.max(0, Math.min(window.innerWidth - width, x)),
    y: Math.max(0, Math.min(window.innerHeight - height, y)),
  }
}

// Centered panels animate with transforms. Measure their final layout size,
// so the pet only moves once and never follows the zoom frame by frame.
export function besidePanel(pos: Position, w: number, h: number, vw: number, vh: number,
  panelWidth: number, panelHeight: number, lift = 0) {
  const side = (vw - panelWidth) / 2
  const top = (vh - panelHeight) / 2
  if (pos.x + w <= side || pos.x >= vw - side || pos.y - lift + h <= top || pos.y - lift >= vh - top) return pos
  const left = pos.x + w / 2 < vw / 2
  const margin = Math.max(0, side - w - 12)
  // If the canvas cannot fit in the gutter, keep the close button reachable.
  // Live2D floats 5vh above its container after its entrance.
  const y = !left && side < w ? Math.max(pos.y, Math.min(vh - h, top + 72 + vh * .05)) : pos.y
  return { x: left ? margin : vw - w - margin, y }
}

// Fit the rendered canvas, not the text bubble or the PIXI backing texture.
// If even a small model cannot fit, let clicks pass through to the dialog.
export function fitCanvas(viewport: number, panel: number, width: number) {
  const available = (viewport - panel) / 2
  const scale = available >= width ? 1 : Math.max(.4, (available - 4) / width)
  return { scale, interactive: width * scale <= available }
}

export function usePetPlacement(pos: Ref<Position>, width: number, height: number,
  inDialog?: () => HTMLElement | null, root?: Ref<HTMLElement | null>) {
  const viewportWidth = ref(window.innerWidth)

  const fit = ref({ scale: 1, interactive: true, origin: 'center' })
  function restoreSize() {
    // Keep the anchor while the canvas grows back to avoid a jump on close.
    fit.value = { scale: 1, interactive: true, origin: fit.value.origin }
  }
  let home: Position | undefined
  let parked: Position | undefined
  let motion: Animation | undefined

  function moveTo(next: Position) {
    const el = root?.value
    const from = el?.getBoundingClientRect()
    motion?.cancel()
    pos.value = next
    if (!el || !from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    motion = el.animate([
      { translate: `${from.left - next.x}px ${from.top - next.y}px` },
      { translate: '0 0' },
    ], { duration: 280, easing: 'ease-out' })
  }

  function align(panel: HTMLElement | null) {
    // A drag during the previous dialog replaces its original return spot.
    if (parked && parked !== pos.value) home = parked = undefined
    if (!panel) {
      restoreSize()
      if (home) moveTo(clampPetPosition(home.x, home.y, width, height))
      home = parked = undefined
      return
    }
    const next = besidePanel(pos.value, width, height, window.innerWidth, window.innerHeight,
      panel.offsetWidth, panel.offsetHeight, window.innerHeight * .05)
    if (next !== pos.value) {
      fit.value = {
        ...fitCanvas(window.innerWidth, panel.offsetWidth, width),
        origin: next.x + width / 2 < window.innerWidth / 2 ? 'left' : 'right',
      }
    } else restoreSize()
    if (next.x === pos.value.x && next.y === pos.value.y) return
    home ??= pos.value
    moveTo(next)
    parked = pos.value
  }
  if (inDialog) watch(inDialog, (panel, _, cleanup) => {
    align(panel)
    if (!panel) return
    const observer = new ResizeObserver(() => align(panel))
    observer.observe(panel)
    cleanup(() => observer.disconnect())
  }, { flush: 'post', immediate: true })
  onScopeDispose(() => motion?.cancel())

  function onResize() {
    viewportWidth.value = window.innerWidth
    if (parked && parked !== pos.value) home = parked = undefined
    const { x, y } = pos.value
    const next = clampPetPosition(x, y, width, height)
    if (x !== next.x || y !== next.y) pos.value = next
    if (parked) parked = pos.value
    if (inDialog) align(inDialog())
  }

  onMounted(() => {
    onResize()
    window.addEventListener('resize', onResize)
  })
  onScopeDispose(() => window.removeEventListener('resize', onResize))

  // 视口变化时即使坐标仍有效，气泡也可能需要换边。
  const placement = computed(() => pos.value.x + width / 2 > viewportWidth.value / 2 ? 'left' : 'right')
  return { placement, fit }
}
