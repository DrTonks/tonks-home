export type HeadGesture = 'curious' | 'warm' | 'listen' | 'beat'

// Degrees added in local space after Spine has mixed the authored poses.
// One clock, independent of the arm relay, lip attachment and gaze track.
const gestures = {
  curious: { angle: 10, delay: .16, rise: .46, hold: .80, fall: .60 },
  warm: { angle: 6, delay: .06, rise: .46, hold: .68, fall: .62 },
  listen: { angle: 7, delay: .08, rise: .34, hold: .52, fall: .46 },
  beat: { angle: 3, delay: 0, rise: .34, hold: .12, fall: .54 },
}

export function createHeadMotion() {
  let active: HeadGesture | undefined
  let age = 0, side = 1, angle = 0, start = 0
  const ease = (t: number) => t * t * (3 - 2 * t)
  return {
    cue(kind: HeadGesture, direction: number) {
      active = kind
      side = direction < 0 ? -1 : 1
      age = 0
      start = angle
    },
    release() {
      active = undefined
    },
    step(dt: number, base: number) {
      const g = active && gestures[active]
      if (!g) {
        angle *= Math.exp(-dt / .125)
        if (Math.abs(angle) < .01) angle = 0
      } else {
        age += dt
        const t = Math.max(0, age - g.delay)
        if (t < g.rise) angle = start + (side * g.angle - start) * ease(t / g.rise)
        else {
          const out = Math.max(0, (t - g.rise - g.hold) / g.fall)
          angle = side * g.angle * (1 - ease(Math.min(1, out)))
          if (out >= 1) active = undefined
        }
      }
      // Limit added rotation when a pose is already tilted in this direction.
      return angle > 0 ? Math.min(angle, Math.max(0, 13 - base))
        : Math.max(angle, Math.min(0, -13 - base))
    },
  }
}
