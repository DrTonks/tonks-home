<script setup lang="ts">
import { onMounted, onScopeDispose, ref, watch } from 'vue'
import { useClickHalo } from '@/useClickHalo'
import { createPetState, W, H } from '../pet/state'
import { usePetWalk } from '../pet/usePetWalk'
import { findPerch, perchPosition, type Edge } from '../pet/perch'
import { clampPetPosition } from '../pet/usePetPlacement'
import SeatedBoots from '../pet/SeatedBoots.vue'
import ClickSparkles from './ClickSparkles.vue'
import ContextMenu from '../ContextMenu.vue'

const props = defineProps<{ sprite: string; leaving: boolean }>()
const emit = defineEmits<{ left: []; seatReady: [value: boolean] }>()
const sparkles = ref<InstanceType<typeof ClickSparkles>>()
const rising = ref(false)
let riseTimer = 0
let afterRise: (() => void) | undefined
type Drag = { id: number; x: number; y: number; origin: { x: number; y: number }; edge?: Edge }
let pointer: Drag | undefined
let ready = false
const fading = ref(false)
let bounce: Animation | undefined
let farewellTimer = 0
const layer = ref<HTMLElement>()
const mark = ref<HTMLElement>()
const state = createPetState()
const { pos, walking, seated, dragging } = state
const entrance = ref(true)
watch([walking, seated, dragging], () => { entrance.value = false }, { once: true })
const scale = ref(1)
const menu = ref(false)
const point = ref({ x: 0, y: 0 })
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const halo = useClickHalo()
const reaction = ref('')
let until = 0
let initial = { x: 0, y: 0 }
let manualSeat: number | undefined
let floor = 0
const walk = usePetWalk(state, () => false, () => {}, () => {}, () => react('…'))
const { root, canvas } = walk

function speech() {
  return layer.value?.closest('dialog')?.querySelector<HTMLElement>('.speech')
}

// Reserve the nameplate at the left. For the default spot, also leave
// open space for the centre avatar and the next speaker's silhouette.
function seatCenter(card: HTMLElement, preferred: number, auto = false) {
  const edge = card.getBoundingClientRect()
  const title = card.querySelector('.speaker')?.getBoundingClientRect()
  const nameEnd = title?.right ?? edge.left
  const min = nameEnd + 56
  if (!auto) return Math.max(min, Math.min(preferred, edge.right - 38))
  const idolWidth = card.parentElement?.querySelector<HTMLElement>('.idol')?.offsetWidth ?? 0
  const max = edge.right - 24 - .36 * idolWidth - W / 2
  if (max >= innerWidth / 2 + 125) return Math.min(max, preferred)
  // On narrow windows, only the tapered end of the nameplate may sit
  // behind a sleeve. Leave the avatar itself visible for its next cue.
  const left = innerWidth / 2 - 125
  const nearAvatar = floor - H < innerHeight / 2 + 55
  const inset = nearAvatar && left < min ? nameEnd + 36 : min
  return Math.max(inset, Math.min(max, left))
}

function place(first = false) {
  const atHome = Math.hypot(pos.value.x - initial.x, pos.value.y - initial.y) <= 4
  const r = mark.value!.getBoundingClientRect()
  const card = speech()
  scale.value = r.height / H
  floor = r.bottom
  const center = card ? seatCenter(card, r.x, true) : r.x
  initial = { x: center - W / 2, y: r.y + (r.height - H) / 2 }
  if (card && seated.value && manualSeat !== undefined) {
    // Preserve the visitor's chosen spot on the ledge as the card resizes.
    const edge = card.getBoundingClientRect()
    const x = seatCenter(card, edge.left + manualSeat * edge.width) - W / 2
    pos.value = { x: perchPosition(edge, x, innerWidth).x, y: initial.y }
  } else if (first || seated.value || atHome) pos.value = { ...initial }
  else {
    // usePetWalk commits the visible position before this resize listener.
    const p = clampPetPosition(pos.value.x, pos.value.y, W, H)
    pos.value = { x: p.x, y: Math.min(initial.y, p.y) }
  }
  menu.value = false
}

function finishRise(event?: AnimationEvent) {
  if (!rising.value || (event && !event.animationName.startsWith('stand-up'))) return
  clearTimeout(riseTimer)
  manualSeat = undefined
  seated.value = rising.value = false
  const run = afterRise
  afterRise = undefined
  run?.()
}

function standThen(run?: () => void): void {
  if (!seated.value) return run?.()
  afterRise = run
  if (rising.value) return
  rising.value = true
  if (reduced.matches) finishRise()
  else riseTimer = window.setTimeout(finishRise, 480)
}

function lowerAt(x: number) {
  walk.finishForSeat()
  const style = root.value?.style
  style?.setProperty('--seat-x', (pos.value.x - x) / scale.value + 'px')
  style?.setProperty('--seat-y', (pos.value.y - initial.y) / scale.value + 'px')
  pos.value = { x, y: initial.y }
  seated.value = true
}

function highlight(value: boolean) {
  if (ready === value) return
  ready = value
  emit('seatReady', value)
}

function grab(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0 || pointer || props.leaving || !root.value) return
  try { root.value.setPointerCapture(e.pointerId) } catch { return }
  walk.stop()
  afterRise = undefined
  state.moved.value = false
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, origin: pos.value }
}

function canSit(edge: Edge) {
  // findPerch expects the standing sprite's unscaled feet.
  return !!findPerch([edge], pos.value.x, pos.value.y + (scale.value - 1) * H / 2)
}

function drag(e: PointerEvent) {
  if (!pointer || e.pointerId !== pointer.id) return
  const dx = e.clientX - pointer.x
  const dy = e.clientY - pointer.y
  if (!state.moved.value) {
    if (Math.hypot(dx, dy) <= 4) return
    state.moved.value = dragging.value = true
    bounce?.cancel()
    reaction.value = ''
    standThen()
    // Measure once while dragging, then verify against the live box on release.
    pointer.edge = speech()?.getBoundingClientRect()
  }
  pos.value = clampPetPosition(pointer.origin.x + dx, pointer.origin.y + dy, W, H)
  highlight(!!pointer.edge && canSit(pointer.edge))
}

function release(e?: PointerEvent) {
  if (!pointer || (e && e.pointerId !== pointer.id)) return
  const { id } = pointer
  pointer = undefined
  if (root.value?.hasPointerCapture(id)) root.value.releasePointerCapture(id)
  if (!dragging.value) return
  dragging.value = false
  const card = ready && e?.type === 'pointerup' ? speech() : undefined
  highlight(false)
  const edge = card?.getBoundingClientRect()
  if (card && edge && canSit(edge)) {
    const x = seatCenter(card, pos.value.x + W / 2) - W / 2
    const seat = perchPosition(edge, x, innerWidth)
    standThen(() => {
      manualSeat = (seat.x + W / 2 - edge.left) / edge.width
      lowerAt(seat.x)
    })
  } else if (pos.value.y > initial.y) {
    // A miss must not leave the pet blocking text or the next-page button.
    const distance = pos.value.y - initial.y
    pos.value = { ...pos.value, y: initial.y }
    if (e?.type === 'pointerup' && !reduced.matches) {
      bounce = root.value?.animate([{ translate: '0 ' + distance + 'px' }, { translate: '0 0' }],
        { duration: 190, easing: 'ease-out' })
    }
  }
}

function cancelDrag() { release() }

function react(text: string) {
  clearTimeout(until)
  reaction.value = text
  until = window.setTimeout(() => { reaction.value = '' }, 1250)
}
function poke(event?: MouseEvent) {
  const pet = root.value
  if (props.leaving || !pet || (event?.detail && state.moved.value)) return
  if (event?.detail) sparkles.value?.burst(event.clientX, event.clientY)
  else {
    const box = pet.getBoundingClientRect()
    sparkles.value?.burst(box.left + box.width / 2, box.top + box.height / 2)
  }
  bounce?.cancel()
  react('♪')
  if (!reduced.matches && !seated.value) bounce = pet.animate([
    { translate: '0 0' }, { translate: '0 -14px', offset: .4 }, { translate: '0 0' },
  ], { duration: 350, easing: 'ease-out', composite: 'add' })
}
function call(x: number, y: number): void {
  if (props.leaving || pointer) return
  if (seated.value) return standThen(() => call(x, y))
  react('')
  const half = H * scale.value / 2
  const mid = pos.value.y + walk.offsetY() + H / 2
  // Leave headroom for two consecutive 15px take-off arcs.
  const target = {
    x: Math.max(0, Math.min(innerWidth, x)),
    y: Math.abs(mid-y) <= half ? mid : Math.min(floor - half, Math.max(y, half + 32)),
  }
  if (!reduced.matches) return walk.summon(target)
  pos.value = { x: Math.max(0, Math.min(innerWidth - W, x - W/2)), y: target.y - H/2 }
}
function wallpaper(e: MouseEvent) {
  halo(e.clientX, e.clientY, layer.value)
  if (e.detail >= 2 || reaction.value === '？') call(e.clientX, e.clientY)
  else react('？')
}
function context(e: MouseEvent) {
  if (pointer || props.leaving) return
  point.value = { x: e.clientX, y: e.clientY }
  menu.value = true
}
const items = [
  { label: '戳一戳', action: poke },
  { label: '散散步', action: () => call(pos.value.x + W/2 + (pos.value.x + W/2 > innerWidth/2 ? -250 : 250), pos.value.y + H/2) },
  { label: '回到原位', action: () => standThen(() => {
    walk.stop()
    walk.finishForSeat()
    if (reduced.matches) pos.value = { ...initial }
    else void walk.start({ kind: 'panel', target: initial, valid: () => true, arrive: () => {} })
  }) },
]

function sit() {
  if (!root.value || !props.leaving || fading.value) return
  // If motion is disabled away from the ledge or the walking rig could
  // not load, fade in place rather than teleporting or sitting midair.
  const lower = !seated.value && Math.abs(pos.value.x - initial.x) <= 3 && Math.abs(pos.value.y - initial.y) <= 3
  if (lower) lowerAt(initial.x)
  root.value.style.setProperty('--fade-lag', lower ? '.68s' : '0s')
  fading.value = true
  farewellTimer = window.setTimeout(finishFarewell, reduced.matches ? 240 : 2500)
}

// Wait for a previous step to settle. Use the same exact-target journey as
// a panel visit: jump only for a height change, walk the rest and turn front.
async function returnHome(): Promise<void> {
  if (!props.leaving || fading.value || walking.value || walk.pending.value || document.hidden) return
  if (rising.value) return standThen(returnHome)
  if (seated.value) return sit()
  const home = initial
  const level = Math.abs(home.y - pos.value.y) <= 3
  if (reduced.matches || home.y < 0 || (level && Math.abs(home.x - pos.value.x) <= 3)) return sit()
  const valid = () => props.leaving && initial === home && !reduced.matches
  await walk.start({
    kind: 'panel',
    target: { x: home.x, y: level ? pos.value.y : home.y },
    valid, arrive: sit,
  })
  // start() resolves when the rig is ready, not when the route ends.
  if (valid() && !document.hidden && !walking.value && !walk.pending.value) sit()
}

function finishFarewell(event?: AnimationEvent) {
  if (event && !event.animationName.startsWith('fade-out')) return
  if (!farewellTimer) return
  clearTimeout(farewellTimer)
  farewellTimer = 0
  emit('left')
}

function farewell() {
  clearTimeout(farewellTimer)
  farewellTimer = 0
  cancelDrag()
  afterRise = undefined
  fading.value = false
  walk.stop()
  if (!props.leaving) return
  menu.value = false
  reaction.value = ''
  clearTimeout(until)
  bounce?.cancel()
  void returnHome()
}

function resize() {
  cancelDrag()
  afterRise = undefined
  finishRise()
  place()
  void returnHome()
}

function motionChange() {
  if (!reduced.matches) return
  finishRise()
  walk.stop()
  walk.finishForSeat()
  void returnHome()
}

watch(() => props.leaving, farewell)
watch(walking, active => { if (!active) void returnHome() })

onMounted(() => {
  place(true)
  if (props.leaving) farewell()
  window.addEventListener('resize', resize)
  window.addEventListener('blur', cancelDrag)
  document.addEventListener('visibilitychange', returnHome)
  reduced.addEventListener('change', motionChange)
})
onScopeDispose(() => {
  cancelDrag()
  clearTimeout(riseTimer)
  clearTimeout(farewellTimer)
  bounce?.cancel()
  clearTimeout(until)
  window.removeEventListener('resize', resize)
  window.removeEventListener('blur', cancelDrag)
  document.removeEventListener('visibilitychange', returnHome)
  reduced.removeEventListener('change', motionChange)
})
</script>

<template>
  <div ref="layer" class="stage-pet" :class="{ leaving }" :inert="leaving" @click.self="wallpaper">
    <i ref="mark" class="anchor" :style="{ height: H + 'px' }"></i>
    <button ref="root" type="button" class="pixel cursor-grab active:cursor-grabbing" :class="{ seated, rising, dragging, fading }" aria-label="戳戳普瑞赛斯" aria-haspopup="menu"
      :style="{ left: pos.x+'px', top: pos.y+'px', width: W+'px', height: H+'px', transform: 'scale(' + scale + ')' }"
      @pointerdown="grab" @pointermove="drag" @pointerup="release" @pointercancel="release"
      @lostpointercapture="release" @dragstart.prevent @click="poke" @contextmenu.prevent="context">
      <span v-show="!walking" class="figure" @animationend.self="finishFarewell">
        <span class="body" @animationend.self="finishRise">
          <img class="pet" :class="{ entrance }" draggable="false" alt=""
            :src="'/assets/pet/' + (leaving || reaction === '♪' ? 'happy' : sprite) + '.png'" />
          <SeatedBoots v-if="seated" />
        </span>
      </span>
      <canvas v-show="walking" ref="canvas" width="150" height="226"></canvas>
      <span v-if="reaction" class="reaction">{{ reaction }}</span>
    </button>
    <ClickSparkles ref="sparkles" />
    <ContextMenu v-bind="point" :host="layer" :items="items" :show="menu" @close="menu = false" />
  </div>
</template>

<style scoped>
.stage-pet { position: absolute; inset: 0; }
.stage-pet.leaving { z-index: 1; pointer-events: none; }
.anchor {
  position: absolute;
  /* Keep the 110px avatar clear when the second speaker enters. */
  left: calc(50% + clamp(130px, 14vw, 174px));
  bottom: calc(var(--box) + var(--edge) - 1px);
  max-height: calc(100% - var(--box) - var(--edge) - 24px);
  pointer-events: none;
}
.pixel.dragging, .pixel.seated { z-index: 1; }
.pixel.seated::after { content: ''; position: absolute; inset: 100% 24% -11%; }
.pixel { position: absolute; touch-action: none; border: 0; padding: 0; background: transparent; filter: drop-shadow(0 6px 9px #1d13294a); }
.pixel img, .pixel canvas { width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; pointer-events: none; }
.figure, .body { display: block; pointer-events: none; position: relative; width: 100%; height: 100%; }
.reaction {
  position: absolute; left: -12px; top: 0; min-width: 37px; padding: 2px 7px;
  border-radius: 15px 15px 0 15px; font-size: 22px; font-weight: bold;
  color: var(--ink); background: var(--paper); pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .entrance { animation: hop .6s .32s ease-in-out; transform-origin: center bottom; }
  .reaction { animation: pop .14s ease-out; }
}
/* The lap stays at the dialogue rim. Tuck the shins in slightly so even at
   maximum zoom they clear the top line of the next speaker's text. */
.seated .body { translate: 0 22%; }
.seated .pet { clip-path: inset(0 0 var(--leg-cut, 28%) 0); transform-origin: 50% 70%; }
.seated :deep(.boots) { visibility: var(--boots, visible); transform: scaleY(.83); }
@media (prefers-reduced-motion: no-preference) {
  .fading .figure { animation: fade-out .8s var(--fade-lag) both; }
  .seated .body { animation: sit .62s both; }
  .seated .pet { animation: lean .62s ease-out both; }
  .seated :deep(.boots) { animation: tuck .62s both; }
  .rising .body { animation: stand-up .38s both; }
  .rising .pet { animation: straighten .38s both; }
  .rising :deep(.boots) { animation: unfold .38s both; }
}
@keyframes sit {
  0%,17% { --leg-cut: 0%; --boots: hidden; }
  18%,100% { --leg-cut: 28%; --boots: visible; }
  0% { translate: var(--seat-x) var(--seat-y); }
  18% { translate: var(--seat-x) calc(var(--seat-y) + 3px); }
  65% { translate: 0 calc(22% + 2px); }
  83% { translate: 0 calc(22% - 1px); }
  100% { translate: 0 22%; }
}
@keyframes lean {
  0%,17% { transform: none; }
  51% { transform: translateX(-2px) rotate(-2deg) scaleY(.966); }
  80% { transform: rotate(.6deg); }
  100% { transform: none; }
}
@keyframes tuck {
  0%,18% { transform: scale(.91,1.26); }
  64% { transform: scale(1,.78); }
  to { transform: scaleY(.83); }
}
/* Both leg layers switch on the same animation frame. */
@keyframes stand-up {
  0% { translate: 0 22%; }
  22% { translate: 0 calc(22% + 2px); }
  0%,82% { --leg-cut: 28%; --boots: visible; }
  83%,100% { --leg-cut: 0%; --boots: hidden; }
  to { translate: 0; }
}
@keyframes straighten {
  0%,100% { transform: none; }
  45% { transform: translateX(-2px) rotate(-2deg) scaleY(.966); }
}
@keyframes unfold {
  0% { transform: scaleY(.83); }
  25% { transform: scaleY(.78); }
  82%,100% { transform: scale(.93,1.24); }
}
@keyframes fade-out {
  from { filter: brightness(1); opacity: 1; }
  56% { filter: brightness(0); opacity: 1; }
  to { filter: brightness(0); opacity: 0; }
}
@keyframes pop { from { opacity: 0; transform: translateY(5px); } }
@keyframes hop {
  0%,100% { transform: none; }
  18%,78% { transform: scale(1.03,.95); }
  46% { transform: translateY(-9%) rotate(-2deg); }
}
</style>
