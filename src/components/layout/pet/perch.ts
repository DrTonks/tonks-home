import { H, W } from './state'
import type { Point } from './petJourney'

export type Edge = { top: number; left: number; right: number }

// The lap rests at 75% of the standing sprite. Allow a modest reduction on
// high cards, but never crop the head or shrink to fit a sliver of space.
const lap = H * .75
const headroom = 6
const minTop = lap * .75 + headroom

export function panelSeat(edge: Edge, x: number, width: number) {
  if (edge.top < minTop || edge.right - edge.left < W + 120) return null
  // Leave the close button and the panel title clear.
  const center = x + W / 2 < (edge.left + edge.right) / 2
    ? edge.left + Math.min(190, (edge.right - edge.left) / 2) : edge.right - 108
  return perchPosition(edge, center - W / 2, width)
}

export function perchPosition(edge: Edge, x: number, width: number) {
  const inset = Math.min(22, (edge.right - edge.left) / 2)
  const center = Math.max(edge.left + inset, Math.min(edge.right - inset, x + W / 2))
  const y = Math.max(0, edge.top - H)
  return {
    x: Math.max(0, Math.min(width - W, center - W / 2)),
    y,
    shift: edge.top - y - lap,
    scale: Math.min(1, (edge.top - headroom) / lap),
  }
}

function nearTop(depth: number) {
  return depth >= -52 && depth <= H * .68
}

// Outside the snap zone, approach the nearest edge on foot first. Keep the
// same decision for this opening even if the panel needs a layout replan.
export function panelTrip(edge: Edge, from: Point, width: number, height: number, roll: number) {
  const near = nearTop(from.y + H - edge.top)
  const seat = near || roll < .5 ? panelSeat(edge, from.x, width) : null
  const left = from.x + W / 2 < (edge.left + edge.right) / 2
  const side = {
    x: left ? Math.max(0, edge.left - W - 12) : Math.max(0, Math.min(width - W, edge.right + 12)),
    // Leave the close control clear when there isn't a full gutter.
    y: !seat && !left && width - edge.right < W
      ? Math.max(from.y, Math.min(height - H, edge.top + 72)) : from.y,
  }
  const direct = near && findPerch([edge], from.x, from.y)
  const via = seat && !direct && Math.abs(side.x - from.x) > 3 ? side : undefined
  return { seat, via, target: seat ?? side, hop: !!seat && !direct }
}

export function findPerch<T extends Edge>(edges: T[], x: number, y: number): T | undefined {
  const center = x + W / 2
  let best: T | undefined
  let distance = Infinity
  for (const edge of edges) {
    const depth = y + H - edge.top
    const outside = Math.max(edge.left - center, center - edge.right, 0)
    if (edge.top < minTop || !nearTop(depth) || outside > 20) continue
    // Prefer the card directly under the body when adjacent snap zones overlap.
    const score = Math.abs(depth - H / 4) + 2 * outside
    if (score < distance) {
      best = edge
      distance = score
    }
  }
  return best
}
