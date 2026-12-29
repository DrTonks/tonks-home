// Offsets in model space. Positive side is screen right. One mutable sample per rig.
export interface BodySample { side: number; lift: number }
export type BodyReader = (out: BodySample) => void
type Bone = { x: number; rotation: number; parent?: Bone | null }
type Skeleton = { findBone(name: string): Bone | null }

function ease(t: number) {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}
function arc(t: number, start: number, peak: number, hold: number, end: number) {
  return ease((t - start) / (peak - start)) * ease((end - t) / (end - hold))
}

// Media seconds from each recording. Do not react to preloaded expression cues.
export function spokenMotion(out: BodySample, id: string, t: number) {
  let amount = 0
  switch (id) {
    case 'back_short': amount = arc(t, .60, 1.05, 1.21, 2.05); break
    case 'back_new': amount = arc(t, .48, 1.02, 1.31, 2.16); break
    case 'back_wry': amount = -.85 * arc(t, 2.05, 2.72, 3.13, 4.02); break
    case 'return_song': amount = .86 * arc(t, 2.59, 3.24, 3.67, 4.74); break
    case 'practice': amount = .72 * arc(t, 1.90, 2.46, 2.59, 3.32); break
    case 'shop': amount = .64 * arc(t, 2.58, 3.17, 3.59, 4.45); break
  }
  out.side = amount * .38
  out.lift = amount * .46
}

export function sungMotion(out: BodySample, t: number, start: number, end: number, strong: boolean) {
  const duration = Math.min(6, end - start)
  if (duration < 2.8) return
  const phase = (t - start) / duration
  const sign = Math.floor(start / 5) % 2 ? -1 : 1
  out.side = sign * (strong ? .78 : .51) * arc(phase, .06, .5, .57, 1)
  // A longer breath, independent of the existing syllable nods.
  out.lift = (strong ? .65 : .25) * arc(phase, .21, .43, .52, .89)
}

export function bridgeMotion(out: BodySample, t: number) {
  out.side = .91 * arc(t, 146.06, 147.24, 147.54, 148.97)
    - .96 * arc(t, 148.97, 150.36, 150.75, 152.02)
    + .57 * arc(t, 152.02, 153.32, 153.45, 154.57)
}

export function createBodyMotion(skeleton: Skeleton) {
  const hip = skeleton.findBone('hip'), waist = skeleton.findBone('body1')
  const chest = skeleton.findBone('body2'), neck = skeleton.findBone('neck')
  if (!hip || !waist || !chest || !neck || waist.parent !== hip ||
      chest.parent !== waist || neck.parent !== chest) return
  const sample = { side: 0, lift: 0 }
  let side = 0, lift = 0, follow = 0
  let hipX = 0, waistR = 0, chestR = 0, chestX = 0, neckR = 0
  return {
    reset() { side = lift = follow = 0 },
    apply(read: BodyReader, dt: number, height: number, settled: boolean) {
      if (dt > 0) {
        sample.side = sample.lift = 0
        if (settled) read(sample)
        const rate = 1 - Math.exp(-dt / (settled ? .105 : .065))
        side += (sample.side - side) * rate
        lift += (sample.lift - lift) * rate
        follow += (side - follow) * (1 - Math.exp(-dt / .085))
      }
      // Cap extra travel on tall displays. Never resize the canvas or its hitbox.
      const gain = Math.min(1, 420 / Math.max(1, height))
      hipX = hip.x; waistR = waist.rotation; chestR = chest.rotation
      chestX = chest.x; neckR = neck.rotation
      hip.x += 6 * gain * side
      waist.rotation -= .27 * gain * side
      chest.rotation -= .17 * gain * follow
      chest.x += 16 * gain * lift
      neck.rotation += .22 * gain * follow
    },
    restore() {
      hip.x = hipX; waist.rotation = waistR; chest.rotation = chestR
      chest.x = chestX; neck.rotation = neckR
    },
  }
}
