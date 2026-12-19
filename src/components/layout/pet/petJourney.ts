import { H, W } from './state'
import { duration, gait, STEP, TURN_MS, type Pose } from './gait'

export type Point = { x: number; y: number }
interface Segment extends Point { dx: number; start: number; ms: number }
interface Jump extends Segment {
  type: 'jump'
  dy: number; speed: number; flight: number; wind: number; land: number
}
interface Walk extends Segment { type: 'walk'; count: number; pace: number }
const gravity = 2050 // CSS px/s²
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
const ease = (u: number) => u * u * (3 - 2 * u)

// All coordinates are viewport pixels. Position is the top-left corner of
// the pet, target is the actual pointer. Both edges of the band count as inside.
export function landingY(y: number, pointer: number, viewport: number) {
  if (pointer >= y && pointer <= y + H) return y
  return clamp(pointer - H / 2, 0, Math.max(0, viewport - H))
}

// Strolls sample a nearby height once. A glance at the pointer can bias
// the route but never sends an idle pet across the entire viewport.
export function strollHeight(from: Point, direction: number, pointer: Point | null,
  height: number, random = Math.random) {
  const roll = random()
  if (roll >= (pointer ? .55 : .25)) return from.y
  const toward = pointer && (pointer.x - from.x - W / 2) * direction > 0
  const maxY = Math.max(0, height - H)
  if (pointer && toward && roll < .35) {
    const target = landingY(from.y, pointer.y, height)
    return from.y + clamp(target - from.y, -104, 104)
  }
  const step = 54 + Math.round(random() * 46)
  const up = from.y >= step && (maxY - from.y < step || random() < .5)
  return clamp(from.y + (up ? -step : step), 0, maxY)
}

export function planJourney(from: Point, target: Point, stride: number, width: number, height: number,
  mode: 'call' | 'cursor' | 'stroll' | 'panel' | 'perch' = 'call') {
  const dx = target.x - from.x - W / 2
  const side = dx < 0 ? -1 : 1
  const exact = mode === 'stroll' || mode === 'panel' || mode === 'perch'
  const margin = exact ? 0 : W / 2 + (mode === 'cursor' ? 64 : 14)
  const endX = clamp(from.x + side * Math.max(0, Math.abs(dx) - margin), 0, Math.max(0, width - W))
  // A stroll has an explicit destination centre. Calls use the pointer band.
  const rise = from.y - (exact
    ? clamp(target.y - H / 2, 0, Math.max(0, height - H))
    : landingY(from.y, target.y, height))
  const hops = rise > 0 ? Math.ceil(rise / 104) : Number(rise < 0 || (mode === 'perch' && from.y > 5))
  let { x, y } = from
  let total = 0
  const segments: (Jump | Walk)[] = []
  for (let i = 1; i <= hops; i++) {
    const dy = from.y - rise * i / hops - y
    const step = side * Math.min(Math.abs(endX - x), 76)
    const peak = Math.max(0, -dy) + clamp(Math.min(y, y + dy), 0, 15)
    const speed = Math.sqrt(2 * gravity * peak)
    const flight = (speed + Math.sqrt(Math.max(0, speed ** 2 + 2 * gravity * dy))) / gravity
    // A resting glance advances at most one hop before waiting again.
    const again = i < hops && mode !== 'cursor'
    const wind = i === 1 ? 120 : 0
    const land = again ? 176 : clamp(130 + dy * .12, 130, 185)
    const ms = wind + 1000 * flight + land
    segments.push({ type: 'jump', x, y, dx: step, dy, speed, flight, wind, land, ms, start: total })
    x += step
    y += dy
    total += ms
    if (mode === 'cursor') break
  }
  if (Math.abs(endX - x) > 3 && mode !== 'cursor') {
    const count = Math.max(1, Math.round(Math.abs(endX - x) / stride))
    const pace = mode === 'call' || mode === 'panel' || mode === 'perch' ? .76 : 1
    const ms = (duration(count) - 2 * TURN_MS) * pace
    segments.push({ type: 'walk', x, y, dx: endX - x, count, pace, ms, start: total })
    x = endX
    total += ms
  }
  return { segments, side, x, y, total }
}

function jumpFrame(h: Jump, time: number) {
  const u = clamp((time - h.wind) / (1000 * h.flight))
  const prep = h.wind ? clamp(time / h.wind) : 1
  const land = clamp((time - h.wind - h.flight * 1000) / h.land)
  const falling = h.dy > 0
  // The landing compression doubles as the next take-off. Descending
  // straightens the legs earlier and absorbs more of the impact.
  const press = prep < 1 ? Math.sin(Math.PI * prep) ** 2
    : Math.sin(Math.PI * Math.sqrt(land)) ** 2 * (falling ? 1.22 : 1)
  const lift = Math.sin(Math.PI * (falling ? 1 - (1 - u) ** 1.52 : u)) ** 2
  const push = ease(prep) * (1 - ease(land)) * (h.wind ? 1 : ease(clamp(u * 5)))
  const leg = (x: number, height: number, pitch: number) =>
    ({ x: x * lift, lift: height * lift, pitch: pitch * lift, travel: 0 })
  const pose: Pose = {
    distance: 0, near: leg(falling ? -6 : -10, falling ? 7 : 12, .38),
    far: leg(7, falling ? 3 : 5, -.08), rise: 2 - 9.5 * press + 1.1 * lift,
    shift: 1.3 * press, lean: .073 * press + .04 * push + .028 * lift,
    load: 2.32 * press + .36 * lift, sway: -1.05 * press + (falling ? 2.06 : 1.76) * lift,
    hair: .064 * push * Math.sin((u - .14) * Math.PI) + .032 * press,
    hem: -.06 * press + .088 * push * Math.sin((u - .15) * Math.PI),
  }
  const t = u * h.flight
  return { x: h.x + h.dx * u, y: h.y - h.speed * t + gravity * t * t / 2, pose,
    landAt: h.start + h.ms }
}

export function sampleJourney(route: ReturnType<typeof planJourney>, elapsed: number, stride: number) {
  const segment = route.segments.find(s => elapsed < s.start + s.ms)
  if (!segment) return { x: route.x, y: route.y, pose: null, landAt: 0 }
  const t = elapsed - segment.start
  if (segment.type === 'jump') return jumpFrame(segment, t)
  const pose = gait(TURN_MS + t / segment.pace, segment.count)
  const scale = Math.abs(segment.dx) / (stride * segment.count)
  pose.near.x *= scale
  pose.far.x *= scale
  return { x: segment.x + segment.dx * pose.distance / (STEP * segment.count), y: segment.y, pose, landAt: 0 }
}
