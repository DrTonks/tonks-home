// Coordinates in the original 150 × 226 standing frame. A half step at
// either end keeps the planted shoe stationary while the body gains speed.
export const SIDE_SCALE = 1.055
export const STEP = 36
export const STEP_MS = 390
export const TURN_MS = 125
export const LEAD_MS = TURN_MS + 95
export const REST_MS = 105
export const FRAME_W = 150
export const FRAME_H = 226

export function duration(steps: number) {
  return LEAD_MS + (steps + 1) * STEP_MS + REST_MS + TURN_MS
}

export interface Foot { x: number; lift: number; pitch: number; travel: number }
export interface Pose {
  distance: number; near: Foot; far: Foot; rise: number; sway: number; lean: number; shift: number; load: number
  hair: number; hem: number
}
export const CROSS_MS = TURN_MS + 32
const smooth = (u: number) => u * u * (3 - 2 * u)

const ease = (x: number) => smooth(Math.min(1, Math.max(0, x)))
const HEEL = -.16, TOE = .29

export function gait(ms: number, steps: number): Pose {
  const t = Math.max(0, Math.min(steps + 1, (ms - LEAD_MS) / STEP_MS))
  const i = Math.min(steps, Math.floor(t))
  const u = t - i
  const first = i === 0, last = i === steps
  // Forward speed dips slightly over the supporting foot. Keep velocity
  // continuous at heel strikes, including acceleration and braking.
  const phase = 2 * Math.PI * u
  const surge = .08 * Math.sin(phase) / (2 * Math.PI)
  const center = first ? .5 * u * u + u * surge
    : last ? i - .5 * (1 - u) ** 2 + (1 - u) * surge
    : i - .5 + u + surge
  const distance = center * STEP
  // Each boot turns into the walking stance only while it is in the air.
  // Contact at either end uses the wider, forward-facing resting stance.
  const travel = (contact: number) => contact === 0 || contact === steps ? 0 : 1
  // Heel strike, weight transfer and toe-off are distinct moments.
  const heel = first ? 0 : HEEL * (1 - ease(u / .22))
  const toe = last ? 0 : TOE * ease((u - .68) / .32)
  const plant = { x: i * STEP - distance, lift: 0, pitch: heel + toe, travel: travel(i) }
  const from = Math.max(0, i - 1)
  const to = Math.min(steps, i + 1)
  const arc = Math.sin(Math.PI * u)
  const weight = first || last ? .66 : 1
  const advance = ease((u - .06) / .92)
  const clearance = Math.sin(Math.PI * (u + .08 * Math.sin(Math.PI * u))) ** 2
  const pitchStart = first ? 0 : TOE
  const pitchEnd = last ? 0 : HEEL
  const toeUp = pitchStart + (.42 * weight - pitchStart) * ease(u / .25)
  const swing = {
    travel: travel(from) + (travel(to) - travel(from)) * advance,
    x: (from + (to - from) * advance) * STEP - distance,
    lift: 6.4 * weight * clearance,
    pitch: toeUp + (pitchEnd - toeUp) * ease((u - .25) / .55),
  }
  const [near, far] = i % 2 === 0 ? [swing, plant] : [plant, swing]
  // Contact precedes the low point. Recover over the planted foot,
  // with a slightly faster descent into the next landing.
  const step = u < .15 ? u + 1 : u
  const up = step < .69 ? ease((step - .15) / .54) : ease((1.15 - step) / .46)
  const motion = first ? ease(u / .65) : last ? 1 - ease((u - .18) / .82) : 1
  const load = (1 - up) * motion
  const rise = 2 - (3.75 - 3.45 * up) * motion
  const shift = (i % 2 ? -1 : 1) * arc ** 2 * motion * 1.1
  // Lead with the sternum before raising the first boot. Ease upright
  // while the feet close. Head stays level about the collar.
  const lean = (.064 + .014 * (1 - up)) * ease((ms - TURN_MS) / 225) *
    (last ? 1 - ease(u / .9) : 1)
  const roll = arc * arc
  // Let the sleeves trail the step slightly, without residual motion at rest.
  const arm = smooth(u - .06 * roll)
  const sway = (i % 2 === 0 ? 1 : -1) * (from - i + (to - from) * arm)
  // Short, phase-delayed arcs around the hair roots and waist. Use the
  // gait clock, so a dropped frame cannot leave a spring running at rest.
  const drive = (ms - TURN_MS) / STEP_MS
  const start = Math.sin(Math.PI * Math.min(1, Math.max(0, drive))) ** 2
  const stop = last ? roll : 0
  const follow = (lag: number) => motion * Math.sin(Math.PI * (t - lag))
  const hair = .017 * follow(.27) + .019 * start - .014 * stop
  const hem = .032 * follow(.17) + .035 * start - .032 * stop
  return { distance, near, far, rise, sway, lean, shift, load, hair, hem }
}

// Ease both feet in from the exact pose at interruption. The playback clock
// never waits for the animation. Leave time for the existing 300 ms mic cue.
export function settle(pose: Pose, ms: number): Pose {
  const f = 1 - smooth(Math.min(1, Math.max(0, ms / 115)))
  function foot({ x, lift, pitch, travel }: Foot) {
    return { x: x * f, lift: lift * f, pitch: pitch * f, travel: travel * f }
  }
  return {
    distance: pose.distance, near: foot(pose.near), far: foot(pose.far),
    rise: 2 + (pose.rise - 2) * f, sway: pose.sway * f,
    lean: pose.lean * f, shift: pose.shift * f, load: pose.load * f,
    hair: pose.hair * f, hem: pose.hem * f,
  }
}

// turnside.png is 150 × 228, while the walk canvas (150 × 226) fills
// the 130 × 195 pet box. Match the static frame's object-fit: contain.
export const TURN_FIT_X = FRAME_W * (195 / 130) / 228
export const TURN_FIT_Y = FRAME_H / 228

export function bootPlacement(foot: Foot, near: boolean, pivot: number) {
  const ankle = ankleOffset(foot)
  // The centres of the two standing shoes are at x=74 and x=98.
  const restX = near ? 74 : 98
  const walkingX = near ? 81 : 86
  const x = restX + (walkingX - restX) * foot.travel - 12 * pivot
  return {
    // Stride is measured in the walk canvas, independent of sprite padding.
    x: x + foot.x * SIDE_SCALE / TURN_FIT_X + ankle.x,
    y: 217 - foot.lift + ankle.y - (near ? 0 : 2 * foot.travel) -
      (near ? 2 : 0) * Math.sin(Math.PI * pivot),
  }
}

// A planted shoe rolls around its heel or toe, never around its centre.
// The contact point (pivot, 7) stays in place while the ankle moves.
export function ankleOffset(foot: Foot) {
  const pivot = foot.pitch > 0 ? 8 + 6 * foot.travel : -7
  const sin = Math.sin(foot.pitch), inset = 1 - Math.cos(foot.pitch)
  return { x: pivot * inset + 7 * sin, y: 7 * inset - pivot * sin }
}

// Signed turn, -1 left through 0 front to +1 right. Use two beats for
// a reversal so the front frame is visible even at a low refresh rate.
export function turnAt(from: number, to: number, elapsed: number, duration = TURN_MS) {
  if (from === to) return to
  const progress = (t: number) => Math.min(1, Math.max(0, t / duration))
  if (from * to < 0) {
    if (elapsed < duration) return from * (1 - progress(elapsed))
    return to * progress(elapsed - CROSS_MS)
  }
  return from + (to - from) * progress(elapsed)
}

// Distances are whole strides available on either side of the pet.
// Manual and idle strolls can have a second leg. Keep both within seven steps.
export type Heading = 1 | -1
export interface Stroll {
  direction: Heading
  count: number
  next?: { direction: Heading; count: number; wait: number }
}

export function planStroll(left: number, right: number, random = Math.random): Stroll {
  const direction: Heading = left < 2 || right < 2
    ? (right > left ? 1 : -1)
    : (random() < .5 ? 1 : -1)
  const space = direction === 1 ? right : left
  const pause = space >= 2 && random() < .4
  const count = Math.min(space, pause ? 2 + Math.floor(random() * 3) : 4 + Math.floor(random() * 4))
  if (!pause) return { direction, count }
  const reverse = space - count < 2 || random() < .6
  return {
    direction, count,
    next: {
      direction: reverse ? (direction === 1 ? -1 : 1) : direction,
      count: Math.min(reverse ? count : space - count, random() < .5 ? 2 : 3),
      wait: 1080 + random() * 480,
    },
  }
}
