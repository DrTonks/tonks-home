import { H, W } from './state'

type Edge = { top: number; left: number; right: number }

// The drop zone reaches from just below the feet to halfway up the sprite.
// Use the nearest edge if adjacent cards both qualify.
export function findPerch<T extends Edge>(edges: T[], x: number, y: number): T | undefined {
  const center = x + W / 2
  let best: T | undefined
  let distance = Infinity
  for (const edge of edges) {
    const depth = y + H - edge.top
    if (edge.top < H || depth < -28 || depth > H / 2) continue
    if (center < edge.left + 22 || center > edge.right - 22) continue
    if (Math.abs(depth) < distance) {
      best = edge
      distance = Math.abs(depth)
    }
  }
  return best
}
