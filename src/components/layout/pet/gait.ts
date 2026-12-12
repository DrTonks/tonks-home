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

export interface Foot { x: number; lift: number; pitch: number }
export interface Pose { distance: number; near: Foot; far: Foot; rise: number; sway: number }
const flat = (x: number): Foot => ({ x, lift: 0, pitch: 0 })

export function gait(ms: number, steps: number): Pose {
  const t = Math.max(0, Math.min(steps + 1, (ms - LEAD_MS) / STEP_MS))
  const i = Math.min(steps, Math.floor(t))
  const u = t - i
  const first = i === 0, last = i === steps
  const center = first ? .5 * u * u : last ? i - .5 * (1 - u) ** 2 : i - .5 + u
  const distance = center * STEP
  const plant = flat(i * STEP - distance)
  const from = Math.max(0, i - 1)
  const to = Math.min(steps, i + 1)
  const arc = Math.sin(Math.PI * u)
  const weight = first || last ? .65 : 1
  const swing = {
    x: (from + (to - from) * u * u * (3 - 2 * u)) * STEP - distance,
    lift: weight * 9 * arc,
    pitch: weight * arc * (.17 + .43 * Math.cos(u * Math.PI)),
  }
  const [near, far] = i % 2 === 0 ? [swing, plant] : [plant, swing]
  const rise = 3 * arc ** 2 * weight + (first ? 2 * (1 - u) : last ? 2 * u : 0)
  return { distance, near, far, rise, sway: (near.x - far.x) / STEP }
}

// Ease both feet in from the exact pose at interruption. The playback clock
// never waits for the animation. Leave time for the existing 300 ms mic cue.
export function settle(pose: Pose, ms: number): Pose {
  const f = (1 - Math.min(1, Math.max(0, ms / 115))) ** 2
  function foot({ x, lift, pitch }: Foot) {
    return { x: x * f, lift: lift * f, pitch: pitch * f }
  }
  return {
    distance: pose.distance, near: foot(pose.near), far: foot(pose.far),
    rise: 2 + (pose.rise - 2) * f, sway: pose.sway * f,
  }
}
