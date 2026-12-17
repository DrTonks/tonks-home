import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { FRAMES, TURN_FRAME_PATH, W, type PetState } from './state'
import type { usePetWalk } from './usePetWalk'

const GRUMPY_CHANCE = .25

// Keep the side pose until the walking renderer takes over, even on a cold load.
export function useWakeGlance(
  state: PetState,
  walk: Pick<ReturnType<typeof usePetWalk>, 'summon' | 'pending' | 'busy'>,
  blocked: () => boolean,
  resume: () => void,
) {
  const glance = shallowRef<{ x: number; y: number; angry: boolean }>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const active = computed(() => !!glance.value)
  const angry = computed(() => !!glance.value?.angry)

  function end() {
    if (!glance.value) return
    clearTimeout(timer)
    timer = undefined
    glance.value = undefined
    document.removeEventListener('visibilitychange', end)
    window.removeEventListener('resize', end)
    if (state.turnDirection.value && state.showFrame.value === TURN_FRAME_PATH) {
      state.turnDirection.value = null
      state.showFrame.value = FRAMES[state.mood.value]
      state.t.blinking = false
      if (state.mood.value === 'idle' && !state.singingState.value && !state.walking.value) resume()
    }
    state.c.mouseLastMove = performance.now()
  }

  function look(x: number, y: number) {
    if (walk.busy.value || blocked()) return
    const grumpy = glance.value?.angry ?? Math.random() < GRUMPY_CHANCE
    glance.value = { x, y, angry: grumpy }
    state.t.blinking = true
    state.turnDirection.value = x < state.pos.value.x + W / 2 ? 'left' : 'right'
    state.showFrame.value = TURN_FRAME_PATH
    document.addEventListener('visibilitychange', end)
    window.addEventListener('resize', end)
    // The first glance already finished. Update the destination while the
    // rig is loading without restarting the pause or rolling the mood again.
    if (walk.pending.value) {
      walk.summon({ x, y })
      return
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      const target = glance.value
      if (target && !target.angry && !blocked() && !walk.busy.value) {
        walk.summon({ x: target.x, y: target.y })
        if (walk.pending.value) return
      }
      end()
    }, grumpy ? 1050 : 580)
  }

  watch(() => active.value && (blocked() || walk.busy.value || state.walking.value),
    stop => { if (stop) end() }, { flush: 'sync' })
  watch(walk.pending, pending => { if (!pending && !timer) end() }, { flush: 'sync' })
  onScopeDispose(end)
  return { active, angry, look, end }
}
