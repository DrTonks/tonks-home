import { onScopeDispose, watch } from 'vue'
import type { PetState } from './state'
import { W, H } from './state'
import { panelTrip, type panelSeat, type Edge } from './perch'
import { besidePanel, clampPetPosition } from './usePetPlacement'
import type { usePetWalk } from './usePetWalk'
import type { Point } from './petJourney'

export function panelEdge(panel: HTMLElement): Edge {
  const left = (window.innerWidth - panel.offsetWidth) / 2
  return { left, right: left + panel.offsetWidth, top: (window.innerHeight - panel.offsetHeight) / 2 }
}

// A panel owns one trip, not an idle loop. Never re-summon after the visitor
// drags the pet, even when a diary page changes size during that drag.
export function usePanelVisit(state: PetState, walk: ReturnType<typeof usePetWalk>,
  panel: () => HTMLElement | null, stand: () => void,
  sit: (element: HTMLElement, edge: Edge, seat: ReturnType<typeof panelSeat>) => void,
  blocked: () => boolean) {
  let home: Point | undefined
  let ticket = 0
  let waiting = false
  let manual = false
  let roll = 1
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')

  function cancel() {
    ++ticket
    waiting = false
    home = undefined
    manual = true
    if (walk.automatic.value?.kind === 'panel') walk.stop()
  }

  function depart() {
    if (!waiting || state.seated.value || state.walking.value || walk.pending.value) return
    const surface = panel()
    if (blocked() || state.dragging.value || state.rageActive.value || state.mood.value !== 'idle' || document.hidden) {
      if (!surface) { home = undefined; waiting = false }
      return
    }
    waiting = false
    const id = ticket
    const { innerWidth: width, innerHeight: height } = window
    const valid = () => id === ticket && surface === panel() && !document.hidden &&
      !state.dragging.value && !state.rageActive.value && state.mood.value === 'idle'
    if (!valid()) return
    const from = state.pos.value
    const edge = surface && panelEdge(surface)
    const trip = edge && !motion.matches ? panelTrip(edge, from, width, height, roll) : null
    const seat = trip?.seat
    const goal = surface
      ? trip?.target ?? besidePanel(from, W, H, width, height, surface.offsetWidth, surface.offsetHeight)
      : home && clampPetPosition(home.x, home.y, W, H)
    if (!goal) return
    const arrive = () => {
      if (!valid()) return
      if (!surface) { home = undefined; return }
      if (!surface.isConnected || !seat || !edge) return
      const current = panelEdge(surface)
      if (Math.abs(current.top - edge.top) < 3) sit(surface, current, seat)
    }
    const close = Math.hypot(goal.x - from.x, goal.y - from.y) < 4
    if (surface && (seat || !close)) home ??= { ...from }
    if (close && !trip?.via) { arrive(); return }
    if (motion.matches) {
      state.pos.value = { x: goal.x, y: goal.y }
      arrive()
    } else void walk.start({ kind: 'panel', target: goal, via: trip?.via, hop: trip?.hop, valid, arrive })
  }

  watch(panel, (surface, previous, cleanup) => {
    if (!previous && !waiting && walk.automatic.value?.kind !== 'panel') home = undefined
    ++ticket
    waiting = false
    // A second dialog can interrupt the return trip. Keep the original
    // location only while that trip is still waiting, loading or moving.
    if (walk.automatic.value?.kind === 'panel') walk.stop()
    if (previous) stand()
    if (!previous) manual = false
    if (manual || (!surface && !home)) return
    const go = () => { if (!manual) { waiting = true; depart() } }
    if (!surface) { go(); return }
    roll = Math.random()
    // Observe only this panel. Replan after a real layout change, not CSS zoom.
    let timer = window.setTimeout(go, 360)
    let size = [surface.offsetWidth, surface.offsetHeight]
    const replan = () => {
      if (manual) return
      size = [surface.offsetWidth, surface.offsetHeight]
      ++ticket
      waiting = false
      if (walk.automatic.value?.kind === 'panel') walk.stop()
      stand()
      clearTimeout(timer)
      if (!document.hidden) timer = window.setTimeout(go, 180)
    }
    const observer = new ResizeObserver(() => {
      if (size[0] !== surface.offsetWidth || size[1] !== surface.offsetHeight) replan()
    })
    observer.observe(surface)
    window.addEventListener('resize', replan)
    document.addEventListener('visibilitychange', replan)
    cleanup(() => {
      clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener('resize', replan)
      document.removeEventListener('visibilitychange', replan)
    })
  }, { immediate: true, flush: 'post' })
  watch([state.seated, state.walking, walk.pending, state.dragging, state.rageActive, state.mood, blocked], depart, { flush: 'post' })
  onScopeDispose(() => { ++ticket })
  return { cancel }
}
