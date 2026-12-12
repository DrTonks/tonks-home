import { computed, shallowRef, onMounted, onScopeDispose, ref, watch, type Ref } from 'vue'
import { type PetState, W, H, FRAMES, TURN_FRAME_PATH } from './state'
import { clampPetPosition } from './usePetPlacement'
import { planStroll, type Stroll, duration, FRAME_H, FRAME_W, gait, settle, SIDE_SCALE, STEP, turnAt, CROSS_MS, TURN_MS, REST_MS, type Pose } from './gait'

const scaleX = W * SIDE_SCALE / FRAME_W
export const stride = STEP * scaleX
export type AutoWalk = Stroll & {
  kind: 'cursor' | 'idle' | 'interlude'
  valid: () => boolean
}
const limit = 7
const frameInterval = 1000 / 60
const stance = gait(0, 1)
const glanceAngle = .5
const gazeDwell = 135
const minLook = 340
const leaveTime = CROSS_MS + TURN_MS + 150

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
  const left = computed(() => Math.max(0, Math.floor(state.pos.value.x / stride)))
  const right = computed(() => Math.max(0, Math.floor((width.value - W - state.pos.value.x) / stride)))
  const steps = computed(() => Math.min(limit, Math.max(left.value, right.value)))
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
  let startX = 0
  let offset = 0
  let lastPose: Pose | null = null
  let facing = 0
  let interrupt: { at: number; pose: Pose | null; facing: number } | undefined

  function commitPosition() {
    if (root.value) root.value.style.translate = ''
    if (!offset) return
    // Placement may have clamped state.pos already on resize. Apply the
    // translation to its original base, then clamp the visible position.
    state.pos.value = clampPetPosition(startX + offset, state.pos.value.y, W, H)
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
    if (!state.singingState.value && !state.rageActive.value && !state.tracking.value &&
        !state.turnDirection.value && state.mood.value === 'idle') resumeIdle()
  }

  // Commit before pointer capture so the grab origin is the visible position.
  // Only the costume continues returning to front, never the horizontal motion.
  function stop() {
    if (pending.value) finish()
    if (!state.walking.value || interrupt) return
    commitPosition()
    interrupt = { at: performance.now(), pose: lastPose, facing }
  }

  async function start(request?: AutoWalk) {
    const room = () => request ? (request.direction === 1 ? right.value : left.value) : steps.value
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
      if (room() < 1 || isBusy(request) || document.hidden || !root.value) return
      const element = root.value
      startX = state.pos.value.x
      const route: Stroll = request
        ? { ...request, count: Math.min(room(), request.count) }
        : planStroll(left.value, right.value)
      let { direction, count, next } = route
      let origin = 0
      let resting: {
        at: number; until: number; from: number; gaze: number
        candidate: number; since: number; followed: boolean
      } | undefined
      const now = performance.now()
      const glance = state.turnDirection.value
      let initial = glance === 'left' ? -1 : glance === 'right' ? 1 : 0
      let startAt = now + (request?.kind === 'interlude' ? 90 : 0)
      let begin = startAt + (initial * direction < 0 ? CROSS_MS : 0)
      pauseIdle(request?.kind)
      state.walking.value = true
      let nextFrame = 0
      let painted = false

      function paint(yaw: number, pose: Pose | null = null) {
        // Six stops per side. Only draw when a new pose is actually visible.
        const angle = Math.round(yaw * 6) / 6
        if (painted && !pose && !lastPose && angle === facing) return
        painted = true
        facing = angle
        lastPose = pose
        if (!angle) {
          ctx!.clearRect(0, 0, FRAME_W, FRAME_H)
          ctx!.drawImage(assets.front, 0, 0, FRAME_W, FRAME_H)
          return
        }
        // Keep the front outfit unmirrored until the shoulders turn.
        if (angle < -.5) {
          ctx!.save()
          ctx!.translate(FRAME_W, 0)
          ctx!.scale(-1, 1)
        }
        assets.drawProfile(ctx!, assets.front, assets.side, pose ?? stance, assets.turn, angle)
        if (angle < -.5) ctx!.restore()
      }

      function move(x: number) {
        if (offset === x) return
        offset = x
        element.style.translate = `${x}px 0`
      }

      function sampleGaze() {
        const { hasPointer, mouseX } = state.c
        const dx = mouseX - (startX + offset + W / 2)
        if (!hasPointer || Math.abs(dx) < W * .2) return 0
        return Math.sign(dx) * glanceAngle
      }

      function tick(now: number) {
        if (!state.walking.value || !ctx) return
        if (interrupt) {
          // Drag and playback own the position already. Only finish the pose.
          const { at, pose, facing: from } = interrupt
          const close = now - at
          const planted = pose ? 145 : 0
          const target = request?.kind === 'cursor' && !state.dragging.value
            ? state.turnDirection.value === 'left' ? -1 : state.turnDirection.value === 'right' ? 1 : 0
            : 0
          const pivot = from * target < 0 ? CROSS_MS : 0
          if ((!from && !target) || close >= planted + pivot + 95) { finish(); return }
          if (pose && close < planted) paint(from, settle(pose, close))
          else paint(turnAt(from, target, close - planted, 95))
        } else if (resting && next) {
          // Let the first glance settle. Follow at most one deliberate change,
          // leaving time to finish the pivot before taking another step.
          const rest = resting
          if (!rest.followed && now < rest.until - leaveTime) {
            const target = sampleGaze()
            if (target !== rest.candidate) {
              rest.candidate = target
              rest.since = now
            } else if (target !== rest.gaze && now - rest.since >= gazeDwell && now - rest.at >= minLook) {
              rest.from = rest.gaze
              rest.gaze = target
              rest.at = now
              rest.followed = true
            }
          }
          paint(turnAt(rest.from, rest.gaze, now - rest.at))
          if (now >= rest.until) {
            initial = rest.gaze
            origin = offset
            direction = next.direction
            count = next.count
            startAt = now
            begin = now + (initial * direction < 0 ? CROSS_MS : 0)
            resting = undefined
            next = undefined
            nextFrame = 0
          }
        } else {
          const end = duration(count)
          const elapsed = (now - begin) * (origin ? .92 : 1)
          if (elapsed < TURN_MS) {
            paint(turnAt(initial, direction, now - startAt))
          } else if (elapsed >= end - TURN_MS - REST_MS) {
            move(origin + direction * stride * count)
            // Cursor steps hand back to the standing side frame, not the front.
            const keepSide = next || (request?.kind === 'cursor' && state.turnDirection.value)
            paint(keepSide ? direction : turnAt(direction, 0, elapsed - end + TURN_MS))
            if (elapsed >= end) {
              if (!next) { finish(); return }
              const gaze = sampleGaze()
              resting = { at: now, until: now + next.wait, from: direction, gaze,
                candidate: gaze, since: now, followed: false }
            }
          } else if (!lastPose || now + 1 >= nextFrame) {
            // Sample the current pose; don't replay skipped frames after a stall.
            nextFrame = (!lastPose || now - nextFrame >= frameInterval ? now : nextFrame) + frameInterval
            const pose = gait(elapsed, count)
            move(origin + direction * pose.distance * scaleX)
            paint(direction, pose)
          }
        }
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
