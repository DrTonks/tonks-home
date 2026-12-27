import type { WelcomeActor } from '../../welcome/actor'
import type { Character, Pose } from './usePhone'

export interface Reaction {
  pose?: Pose
  glance?: Parameters<WelcomeActor['glance']>[0]
  ms: number
}

interface Manner {
  listen: Reaction
  listenEvery: number
  pause: Reaction
  soften: Reaction
  interrupted: Reaction
  quiet: Reaction
}

export const reactions: Record<Character, Manner> = {
  nichika: {
    listen: { glance: 'yes', ms: 1150 },
    listenEvery: 2,
    pause: { glance: 'eye_right', ms: 1550 },
    soften: { glance: 'eye_left', ms: 1550 },
    interrupted: { pose: 'surp1', ms: 780 },
    quiet: { pose: 'think1', ms: 1900 },
  },
  priestess: {
    listen: { pose: 'smile1', ms: 1050 },
    listenEvery: 3,
    pause: { pose: 'think1', ms: 1300 },
    soften: { pose: 'smile2', ms: 1250 },
    interrupted: { pose: 'think1', ms: 950 },
    quiet: { pose: 'think2', ms: 2300 },
  },
}

export const reactionCooldown = 6000
export const sensePauses = true

// One 16 kHz PCM16 frame every 40 ms. Only keep RMS values from the last
// two seconds plus a short pause. These numbers never decide an ASR turn.
const phrase = 50
const pause = 4
const windowFrames = phrase + pause

export class ListeningRhythm {
  private levels = new Float32Array(windowFrames)
  private count = 0
  private last = 0
  private start = 0
  active = false

  begin(now: number) {
    this.clear()
    this.active = true
    this.start = this.last = now
  }

  clear() {
    if (this.count) this.levels.fill(0)
    this.count = 0
    this.active = false
  }

  // At most one extra reaction per confirmed transcript. The time bound
  // also limits a stale listening signal on gateways without listening_end.
  frame(pcm: ArrayBuffer, now: number): 'pause' | 'soften' | 'reset' | undefined {
    if (!this.active) return
    if (now - this.last > 400 || now - this.start > 12000 || pcm.byteLength !== 1280) {
      this.clear()
      return 'reset'
    }
    this.last = now
    const view = new DataView(pcm)
    let sum = 0
    for (let i = 0; i < view.byteLength; i += 2) {
      const sample = view.getInt16(i, true) / 32768
      sum += sample * sample
    }
    const rms = Math.sqrt(sum / 640)
    this.levels[this.count++ % windowFrames] = rms
    if (this.count < windowFrames || now - this.start < 2000) return
    const level = (i: number) => this.levels[(this.count + i) % windowFrames]
    let peak = 0
    for (let i = 0; i < phrase; i++) peak = Math.max(peak, level(i))
    if (peak < .012) return
    // A pause must be much quieter than this speaker, even with auto gain.
    const floor = Math.max(.006, peak * .15)
    for (let i = phrase; i < windowFrames; i++) if (level(i) >= floor) return

    let voiced = 0, varied = 0, silentRun = 0, tail = 0
    for (let i = 0; i < phrase; i++) {
      const strength = level(i)
      if (strength < floor) {
        // Two short phrases on either side of a 400 ms silence are not one long phrase.
        if (++silentRun >= 10) return
        continue
      }
      silentRun = 0
      voiced++
      if (strength < peak * .78) varied++
      if (i >= phrase - 6) tail = Math.max(tail, strength)
    }
    // Reject taps, an almost constant background and a late noise burst.
    if (voiced < 26 || varied < 5 || voiced - varied < 4 || !tail) return
    this.clear()
    return tail < peak * .5 ? 'soften' : 'pause'
  }
}
