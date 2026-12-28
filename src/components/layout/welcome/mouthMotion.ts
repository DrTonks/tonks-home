import type { SingingShape } from '../pet/singingViseme'

// Gate native speech at phrase boundaries, not at every quiet consonant.
// The jaw follows energy, while vowel hints bias lip width. Times in seconds.
export function createMouthMotion() {
  let quiet = 0
  let active = false
  let level = 0
  let round = 0, wide = 0, open = 0

  return {
    reset() {
      quiet = level = round = wide = open = 0
      active = false
    },
    speech(value: number | undefined, dt: number, typing: boolean) {
      if (value === undefined) {
        quiet = 0
        active = typing
      } else if (value >= (active ? .065 : .14)) {
        active = true
        quiet = 0
      } else if (active) {
        quiet += dt
        if (quiet >= .115) active = false
      }
      return active
    },
    lips(shape: SingingShape, dt: number, jaw: number) {
      // Ease into the original round / spread attachment. Compensate for
      // their different dimensions so the swap doesn't jump at the threshold.
      const ease = 1 - Math.exp(-dt / .065)
      round += ((shape === 'oval' ? .61 : Number(shape === 'round')) - round) * ease
      wide += ((shape === 'soft' ? .62 : Number(shape === 'wide')) - wide) * ease
      open += (Number(shape === 'open') - open) * ease
      if (shape === 'closed') return { form: 'closed', width: 1, height: 0 }
      const width = .87 + .13 * jaw - .31 * round + .12 * wide
      const height = jaw * (1 - .4 * wide + .08 * open)
      if (round > .7) return { form: 'round', width: width / .63, height: height / .92 }
      if (wide > .7) return { form: 'wide', width: width / 1.08, height: height / .58 }
      return { form: 'normal', width, height }
    },
    sing(value: number, dt: number) {
      const target = value > .07 ? Math.min(1, value) : 0
      // Open quickly, then taper off into the closed attachment after a rest.
      const response = target > level ? .032 : .055
      level += (target - level) * (1 - Math.exp(-dt / response))
      return level > .09 ? .23 + .77 * level : 0
    },
  }
}
