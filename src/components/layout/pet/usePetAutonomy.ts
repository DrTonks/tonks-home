import { onMounted, onScopeDispose, type Ref } from 'vue'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import { H, W, type PetState } from './state'
import { landingY } from './petJourney'
import { planStroll, type Stroll } from './gait'
import { stride, type AutoWalk, type usePetWalk } from './usePetWalk'

// Space short walks within a long break without consuming the idle stroll budget.
const interludeCooldown = () => 6500 + Math.random() * 2500
const safeGap = 64
export function planAutoWalk(kind: AutoWalk['kind'], x: number, cursor: number | null,
  width: number, random = Math.random): Stroll | null {
  // Leave enough space to avoid taking a hover or click from the user.
  let left = x, right = width - W - x
  if (cursor !== null) {
    if (cursor >= x && cursor <= x + W) return null
    if (cursor < x) left = Math.min(left, x - cursor - safeGap)
    else right = Math.min(right, cursor - x - W - safeGap)
  }
  if (kind === 'idle') {
    const l = Math.max(0, Math.floor(left / stride))
    const r = Math.max(0, Math.floor(right / stride))
    return Math.max(l, r) >= 2 ? planStroll(l, r, random) : null
  }
  let direction: 1 | -1
  if (kind === 'cursor') {
    if (cursor === null) return null
    direction = cursor < x ? -1 : 1
  } else {
    direction = (left < stride * 2 || (right >= stride * 2 && random() < .5)) ? 1 : -1
  }
  const room = Math.floor((direction === 1 ? right : left) / stride)
  if (room < 2) return null
  return { direction, count: Math.min(room, random() < .5 ? 2 : 3) }
}

// Piggyback on the existing half-second gaze check. No new polling loop and
// no repeated probability rolls while the user stays idle.
export function usePetAutonomy(
  state: PetState, walk: ReturnType<typeof usePetWalk>,
  lyrics: { interlude: Readonly<Ref<string | null>>; canStartInterlude: () => boolean },
  occupied: () => boolean,
) {
  const music = useMusicStore()
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const env = usePetEnvStore()
  let lastInput = performance.now()
  let idleAfter = 20_000
  let attempted = false
  function occupiedNow() {
    return occupied() || motion.matches || !document.hasFocus() || document.hidden ||
      !!document.querySelector(
        '[role="dialog"][data-state="open"],dialog[open],textarea:focus,input:focus:not([type="range"]),input[type="range"]:active,[contenteditable="true"]:focus',
      )
  }

  function approachPlan(random = Math.random) {
    const { x, y } = state.pos.value
    const { mouseX, mouseY } = state.c
    // There may still be vertical distance after the last horizontal step.
    if (landingY(y, mouseY, window.innerHeight) !== y && (mouseX <= x - safeGap || mouseX >= x + W + safeGap)) {
      const direction = mouseX < x ? -1 as const : 1 as const
      return { direction, count: 1 }
    }
    return planAutoWalk('cursor', x, mouseX, window.innerWidth, random)
  }

  function canApproach() {
    const { c, t } = state
    if (!t.turnOneShot || !c.hasPointer || !state.turnDirection.value || music.isPlaying ||
        state.singingState.value || state.dragging.value || state.mood.value !== 'idle' || occupiedNow()) return false
    // Check space without rolling the actual step count before the pet sets off.
    return !!approachPlan(() => 0)
  }

  function userInput() {
    lastInput = performance.now()
    if (walk.automatic.value?.kind === 'panel' && !motion.matches && !document.hidden && document.hasFocus()) return
    if (walk.automatic.value || (motion.matches && (state.walking.value || walk.pending.value))) walk.stop()
  }

  function resetIdle() {
    if (!attempted) return
    attempted = false
    idleAfter = 20_000
  }

  function pointerMoved() {
    resetIdle()
    if (walk.automatic.value?.kind === 'cursor' || walk.automatic.value?.kind === 'idle') walk.stop()
  }

  function check(now: number, cooling: boolean, approach = false) {
    const { c } = state
    const idle = now - Math.max(c.mouseLastMove, lastInput)
    if (idle < 1000) resetIdle()
    if (walk.pending.value || state.walking.value || state.tracking.value ||
        state.seated.value || state.dragging.value || state.mood.value !== 'idle' || state.rageActive.value) return false

    let kind: AutoWalk['kind']
    const gap = lyrics.interlude.value
    if (music.isPlaying || state.singingState.value) {
      if (!music.isPlaying || !state.singingState.value || !gap || now < env.nextInterludeAt ||
          !lyrics.canStartInterlude()) return false
      kind = 'interlude'
    } else if (approach && !cooling && c.hasPointer && state.turnDirection.value && state.t.turnOneShot) {
      kind = 'cursor'
    } else {
      if (idle < idleAfter || idle >= 110_000) return false
      kind = 'idle'
    }
    if (kind === 'idle' && now < env.nextStrollAt) return false
    if ((state.t.blinking && !state.turnDirection.value) || state.action.value !== 'idle' || occupiedNow()) return false
    if (kind === 'idle') {
      // At most two chances before the normal cry/sleep timers take over.
      idleAfter = attempted ? Infinity : idle + 38_000 + Math.random() * 14_000
      attempted = true
      if (Math.random() >= .75) return false
    }
    const { x, y } = state.pos.value
    // The music controls can sit directly below the pet. Only reserve a
    // corridor at the pointer's x coordinate when we could actually cover it.
    const sameRow = c.mouseY >= y - 16 && c.mouseY <= y + H + 16
    const cursor = c.hasPointer && (sameRow || kind !== 'interlude') ? c.mouseX : null
    const path = kind === 'cursor' ? approachPlan() : planAutoWalk(kind, x, cursor, window.innerWidth)
    if (!path) return false
    const glance = state.t.turnOneShot
    const valid = () => !occupiedNow() &&
      (kind !== 'cursor' || (c.hasPointer && glance === state.t.turnOneShot && !!state.turnDirection.value)) &&
      (state.walking.value || (state.action.value === 'idle' && (!state.t.blinking || !!state.turnDirection.value))) &&
      (kind === 'interlude'
        ? music.isPlaying && lyrics.interlude.value === gap && (state.walking.value || lyrics.canStartInterlude())
        : !music.isPlaying)
    if (!valid()) return false
    // Reserve the slot before decoding: a slow network should never make us retry every tick.
    if (kind === 'interlude') env.nextInterludeAt = now + interludeCooldown()
    if (kind === 'idle') env.nextStrollAt = now + 48_000 + Math.random() * 22_000
    void walk.start({ ...path, kind, valid })
    return true
  }

  const events = ['pointerdown', 'keydown', 'wheel', 'blur', 'focus'] as const
  onMounted(() => {
    events.forEach(name => window.addEventListener(name, userInput, { passive: true }))
    document.addEventListener('visibilitychange', userInput)
    motion.addEventListener('change', userInput)
  })
  onScopeDispose(() => {
    events.forEach(name => window.removeEventListener(name, userInput))
    document.removeEventListener('visibilitychange', userInput)
    motion.removeEventListener('change', userInput)
  })
  return { check, pointerMoved, canApproach }
}
