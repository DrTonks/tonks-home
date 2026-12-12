import { computed, shallowRef, onMounted, onScopeDispose, ref, watch, type Ref } from 'vue'
import { type PetState, W, H, FRAMES, TURN_FRAME_PATH } from './state'
import { clampPetPosition } from './usePetPlacement'
import { duration, FRAME_H, FRAME_W, gait, settle, SIDE_SCALE, STEP, TURN_MS, type Pose } from './gait'

const scaleX = W * SIDE_SCALE / FRAME_W
export const stride = STEP * scaleX
export type AutoWalk = {
  kind: 'cursor' | 'idle' | 'interlude'
  direction: -1 | 1
  count: number
  valid: () => boolean
}
const limit = 7

async function decode(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

async function loadRig(half?: HTMLImageElement) {
  const [front, turn, side, { drawProfile }] = await Promise.all([
    decode(FRAMES.idle),
    half?.complete && half.naturalWidth ? half : decode(TURN_FRAME_PATH),
    decode('/assets/pet/walk/stand.png'),
    import('./drawWalk'),
  ])
  return { front, turn, side, drawProfile }
}

export function usePetWalk(
  state: PetState,
  blocked: () => boolean,
  pauseIdle: (kind?: AutoWalk['kind']) => void,
  resumeIdle: () => void,
  reportError: () => void,
  turnImage?: () => HTMLImageElement | undefined,
  resumeSong?: () => void,
) {
  const canvas: Ref<HTMLCanvasElement | null> = ref(null)
  const root: Ref<HTMLElement | null> = ref(null)
  const pending = ref(false)
  const width = ref(window.innerWidth)
  const steps = computed(() => Math.max(0, Math.min(limit, Math.floor((width.value - W - state.pos.value.x) / stride))))
  const automatic = shallowRef<AutoWalk>()
  function isBusy(request?: AutoWalk) {
    return blocked() || state.mood.value !== 'idle' || state.rageActive.value ||
      !!state.singingState.value !== (request?.kind === 'interlude') ||
      state.dragging.value || (!!request && !request.valid())
  }
  const busy = computed(() => isBusy())
  let rig: Awaited<ReturnType<typeof loadRig>> | undefined
  let generation = 0
  let raf = 0
  let offset = 0
  let lastPose: Pose | null = null
  let interrupt: { at: number; pose: Pose | null } | undefined

  function commitPosition() {
    if (root.value) root.value.style.translate = ''
    if (!offset) return
    const { x, y } = state.pos.value
    state.pos.value = clampPetPosition(x + offset, y, W, H)
    offset = 0
  }

  function finish() {
    generation++
    pending.value = false
    const reason = automatic.value?.kind
    if (!state.walking.value) {
      automatic.value = undefined
      return
    }
    cancelAnimationFrame(raf)
    commitPosition()
    lastPose = null
    interrupt = undefined
    state.walking.value = false
    automatic.value = undefined
    if (!reason || reason === 'idle') state.c.mouseLastMove = performance.now()
    if (reason === 'interlude' && state.singingState.value) resumeSong?.()
    if (!state.singingState.value && !state.rageActive.value && state.mood.value === 'idle') resumeIdle()
  }

  // Commit before pointer capture so the grab origin is the visible position.
  // Only the costume continues returning to front, never the horizontal motion.
  function stop() {
    if (pending.value) finish()
    if (!state.walking.value || interrupt) return
    commitPosition()
    interrupt = { at: performance.now(), pose: lastPose }
  }

  async function start(request?: AutoWalk) {
    const direction = request?.direction ?? 1
    const room = () => direction === 1 ? steps.value : Math.floor(state.pos.value.x / stride)
    if (pending.value || state.walking.value || isBusy(request) || room() < 1 || document.hidden) return
    const token = ++generation
    automatic.value = request
    pending.value = true
    try {
      const assets = rig ?? await loadRig(turnImage?.())
      if (generation !== token) return
      rig = assets
      const ctx = canvas.value?.getContext('2d')
      if (!ctx) throw new Error('Missing pet canvas')
      const count = Math.min(room(), request?.count ?? limit)
      if (count < 1 || isBusy(request) || document.hidden || !root.value) return
      const element = root.value
      const end = duration(count)
      const now = performance.now()
      const opposite = direction === 1 ? 'left' : 'right'
      // Cross front before reversing a glance or putting the mic away.
      const begin = now + (state.turnDirection.value === opposite || request?.kind === 'interlude' ? 90 : 0)
      pauseIdle(request?.kind)
      state.walking.value = true
      let drawn = -Infinity
      let turned = false

      // Reflect the complete profile in one draw pass, including its
      // planted foot. The front pose never flips, even on interruption.
      function paint(draw: () => void) {
        if (direction === 1) return draw()
        ctx!.save()
        ctx!.translate(FRAME_W, 0)
        ctx!.scale(-1, 1)
        draw()
        ctx!.restore()
      }

      function tick(now: number) {
        if (!state.walking.value || !ctx) return
        const elapsed = now - begin
        if (elapsed < 0 || (interrupt && interrupt.at < begin)) {
          if (interrupt) { finish(); return }
          if (drawn === -Infinity) {
            ctx.clearRect(0, 0, FRAME_W, FRAME_H)
            ctx.drawImage(assets.front, 0, 0, FRAME_W, FRAME_H)
            drawn = now
          }
          raf = requestAnimationFrame(tick)
          return
        }
        const closing = interrupt ? now - interrupt.at : 0
        const done = interrupt ? closing >= (interrupt.pose ? 240 : 95) : elapsed >= end
        if (done) {
          if (!interrupt) offset = direction * stride * count
          finish()
          return
        }
        const half = interrupt ? !interrupt.pose || closing >= 145 : elapsed < TURN_MS || elapsed >= end - TURN_MS
        if (half) {
          if (!interrupt && elapsed >= end - TURN_MS) {
            offset = direction * stride * count
            element.style.translate = `${offset}px 0`
          }
          if (!turned) {
            turned = true
            ctx.clearRect(0, 0, FRAME_W, FRAME_H)
            paint(() => ctx.drawImage(assets.turn, 0, 0, FRAME_W, FRAME_H))
            lastPose = null
          }
        } else if (now - drawn >= 1000 / 30 - 1 || !lastPose) {
          const pose = interrupt?.pose ? settle(interrupt.pose, closing) : gait(elapsed, count)
          if (!interrupt) {
            offset = direction * pose.distance * scaleX
            element.style.translate = `${offset}px 0`
          }
          turned = false
          lastPose = pose
          paint(() => assets.drawProfile(ctx, assets.front, assets.side, pose))
        } else {
          raf = requestAnimationFrame(tick)
          return
        }
        drawn = now
        raf = requestAnimationFrame(tick)
      }
      tick(now)
    } catch (err) {
      if (generation !== token) return
      finish()
      console.warn('[DesktopPet] walk unavailable', err)
      if (!request) reportError()
    } finally {
      if (token === generation) {
        pending.value = false
        if (!state.walking.value) automatic.value = undefined
      }
    }
  }

  const resize = () => { width.value = window.innerWidth; finish() }
  const visibility = () => { if (document.hidden) finish() }
  watch(() => isBusy(automatic.value), (v) => { if (v) stop() }, { flush: 'sync' })
  onMounted(() => {
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', visibility)
  })
  onScopeDispose(() => {
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', visibility)
    finish()
  })
  return { root, canvas, start, stop, pending, busy, steps, automatic, offsetX: () => offset }
}
