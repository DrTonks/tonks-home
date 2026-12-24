<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { MessageBox, Microphone } from '@element-plus/icons-vue'
import ContextMenu from './ContextMenu.vue'
import QuestionBubble from './pet/QuestionBubble.vue'
import SpeechBubble from './pet/SpeechBubble.vue'
import { useSpeechBubble } from './pet/useSpeechBubble'
import { useSpineSinging } from './pet/useSpineSinging'
import { usePanelSpeaker } from './pet/usePanelSpeaker'
import { useIdleNews } from './pet/useIdleNews'
import { petSwitchItems } from './pet/switchItems'
import { usePetEnvStore } from '@/stores/petEnv'
import { usePetQuestions } from '@/composables/usePetQuestions'
import { usePetMemory } from '@/composables/usePetMemory'
import { usePetRecommendation } from '@/composables/usePetRecommendation'
import { usePetQuestionResponder } from '@/composables/usePetQuestionResponder'
import { useWeatherVisitor } from '@/composables/useWeatherVisitor'
import dialogue from '@/data/pet-dialogue-nichika.json'
import type { WelcomeActor } from './welcome/actor'
import { nichikaLayout } from './pet/nichikaSize'

const petEnv = usePetEnvStore()
// The portrait ends mid-leg. Drag along the bottom and preserve the relative
// position through resizes, including ones that occur during a dialog.
const horizontal = ref(1)
const viewport = ref({ w: innerWidth, h: innerHeight })
const panelWidth = ref(0)
const pos = computed(() => nichikaLayout(viewport.value.w, viewport.value.h, horizontal.value, panelWidth.value))
const W = computed(() => pos.value.w)
const H = computed(() => pos.value.h)
const scale = computed(() => pos.value.scale)
const placement = computed(() => horizontal.value >= .5 ? 'left' : 'right')
function resize() {
  viewport.value = { w: innerWidth, h: innerHeight }
}
const canvas = ref<HTMLCanvasElement>()
const actor = shallowRef<WelcomeActor>()
const controller = new AbortController()
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = ref(motion.matches)
const hidden = ref(document.hidden)
const still = ref(false)
const previewFailed = ref(false)
const unavailable = computed(() => previewFailed.value && still.value)
const menu = ref(false)
const point = ref({ x: 0, y: 0 })
const dragging = ref(false)
const muted = ref(false)
const active = computed(() => petEnv.activePetType === 'nichika' && !petEnv.isCollapsing)
const bubble = useSpeechBubble()
const questions = usePetQuestions(() => false)
const writing = ref(false)
const { currentQuestion: question, isActive: asking } = questions
// Let an open question finish, even if music starts while the visitor types.
const { singing, mouth } = useSpineSinging(bubble, () =>
  muted.value || writing.value || !active.value || (bubble.visible.value && !bubble.isMusicMode()))
const memory = usePetMemory()
const weather = useWeatherVisitor()
const responder = usePetQuestionResponder('nichika', dialogue, bubble, getCenter)
const recommendation = usePetRecommendation(() => question.value?.id, () => memory.getValue('user_name'),
  () => weather.getLocationData()?.city || null, respond)
const busy = () => unavailable.value || !active.value || hidden.value || singing.value || dragging.value || asking.value || menu.value
usePanelSpeaker({ pet: 'nichika', bubble, busy, panel: () => petEnv.dialogPanel, figure: () => canvas.value })
const offerNews = useIdleNews('nichika', bubble, () => busy() || petEnv.dialogActive)
let chatter = 0
let speechEnd = 0
let surprised = false
let pointer: { id: number; x: number; y: number; left: number } | undefined
let lastPoke = -1
let loading = false

watch(() => petEnv.dialogPanel, (panel, _, cleanup) => {
  panelWidth.value = panel?.offsetWidth ?? 0
  if (!panel) return
  pointer = undefined
  dragging.value = false
  const observer = new ResizeObserver(() => { panelWidth.value = panel.offsetWidth })
  observer.observe(panel)
  cleanup(() => observer.disconnect())
}, { immediate: true, flush: 'post' })

function getCenter() {
  const inset = W.value * scale.value / 2
  const x = pos.value.x + (pos.value.origin === 'right' ? W.value - inset : inset)
  return { x, y: viewport.value.h - H.value * scale.value / 2 }
}
function ask(showEmpty = true) {
  if (asking.value || singing.value || petEnv.dialogActive) return
  if (!questions.pickQuestion()) {
    if (showEmpty) bubble.say('唔，想问的今天都问完了。下次再聊吧！', true, true)
    return
  }
  bubble.hide()
  asking.value = true
  petEnv.isQuestionActive = true
}
function closeQuestion(reason: 'ignore' | 'reject' | 'skip' = 'skip') {
  if (question.value && reason === 'reject') questions.rejectCurrent(question.value)
  if (question.value?.replyMode === 'action' && reason === 'ignore') responder.dismissAction(question.value)
  if (asking.value) petEnv.isQuestionActive = false
  writing.value = false
  questions.dismiss()
}
function respond(answer: string, recommended = false) {
  const current = question.value
  if (!active.value || !current) return
  const submitted = questions.submitAnswer(current, answer)
  closeQuestion()
  void responder.respond(current, submitted, recommended ? '收到推荐啦。' : '')
}
function say(text: string, startle = false) {
  if (!active.value || singing.value || asking.value || petEnv.dialogActive) return
  surprised = startle
  bubble.say(text, true, true)
}
function poke() {
  if (singing.value) return
  lastPoke = (lastPoke + 1) % dialogue.poke.length
  say(dialogue.poke[lastPoke]!, lastPoke === 0)
}
function signal(_x: number, _y: number, double: boolean) {
  if (!double || busy() || petEnv.dialogActive) return false
  say('嗯？在叫我吗？', true)
  return true
}
defineExpose({ getCenter, signal, provoke: () => say('喂……这个手势我可是看得懂的。', true) })

const items = computed(() => [
  { label: '聊一聊', icon: MessageBox, action: ask, disabled: singing.value || asking.value },
  { label: muted.value ? '跟唱音乐' : '暂停跟唱', icon: Microphone, action: () => { muted.value = !muted.value } },
  ...petSwitchItems(petEnv, singing.value),
])
function context(e: MouseEvent) {
  if (!active.value || petEnv.dialogActive) return
  point.value = { x: e.clientX, y: e.clientY }
  menu.value = true
}
function down(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || petEnv.dialogActive) return
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, left: pos.value.x }
  const element = e.currentTarget as HTMLElement
  element.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!pointer || e.pointerId !== pointer.id) return
  const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y
  if (!dragging.value && Math.hypot(dx, dy) < 5) return
  dragging.value = true
  horizontal.value = Math.max(0, Math.min(1, (pointer.left + dx) / Math.max(1, innerWidth - W.value)))
}
function up(e: PointerEvent) {
  if (pointer?.id !== e.pointerId) return
  const click = e.type === 'pointerup' && !dragging.value
  dragging.value = false
  pointer = undefined
  if (click) poke()
}

function useStill() {
  still.value = true
  actor.value?.dispose()
  actor.value = undefined
}
async function prepare() {
  if (reduced.value || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) {
    still.value = true
    return
  }
  if (loading || actor.value || controller.signal.aborted) return
  loading = true
  const timeout = window.setTimeout(() => { still.value = true }, 800)
  try {
    const { loadWelcomeActor } = await import('./welcome/actor.js')
    if (!canvas.value || controller.signal.aborted) return
    const loaded = await loadWelcomeActor(canvas.value, controller.signal)
    if (controller.signal.aborted) return loaded.dispose()
    actor.value = loaded
    still.value = reduced.value
  } catch {
    if (!controller.signal.aborted) useStill()
  } finally {
    clearTimeout(timeout)
    loading = false
  }
}

watch([actor, singing, asking, bubble.mode, bubble.visible, bubble.text], () => {
  clearTimeout(speechEnd)
  const model = actor.value
  if (!model) return
  model.setVocalTrack(singing.value ? mouth : undefined)
  const speaking = bubble.visible.value && bubble.mode.value === 'typing'
  if (singing.value) model.pose('smile3', 'smile')
  else if (asking.value || (bubble.visible.value && ['thinking', 'status'].includes(bubble.mode.value))) model.pose('think1', 'wait')
  else if (speaking) {
    if (surprised) model.pose('surp1', 'surp')
    else model.pose('smile1', 'smile')
    surprised = false
    model.speaking(true)
    speechEnd = window.setTimeout(() => model.speaking(false), Math.min(6200, 200 + bubble.text.value.length * 90))
  } else model.pose('wait', 'wait')
})
watch([actor, hidden, reduced, active], () => {
  actor.value?.play(active.value && !hidden.value && !reduced.value)
})
watch([singing, active, () => petEnv.dialogActive], () => {
  if (!active.value || petEnv.dialogActive) menu.value = false
  if (!active.value || (singing.value && asking.value)) closeQuestion()
})
function preference() {
  reduced.value = motion.matches
  if (reduced.value) still.value = true
  else if (actor.value) still.value = false
  else void prepare()
}
function visibility() { hidden.value = document.hidden }

function retireActor() {
  const model = actor.value
  if (!model) return
  actor.value = undefined
  const root = canvas.value?.closest<HTMLElement>('.nichika-pet')
  if (!root || petEnv.activePetType === 'nichika' || reduced.value || hidden.value) return model.dispose()

  // Vue unmounts the component before its leave transition. Freeze the last
  // frame, then release WebGL after the fade, even if a rapid switch cancels it.
  model.play(false)
  root.inert = true
  const release = (event?: TransitionEvent) => {
    if (event && (event.target !== root || event.propertyName !== 'opacity')) return
    clearTimeout(fallback)
    root.removeEventListener('transitionend', release)
    model.dispose()
  }
  const fallback = window.setTimeout(release, 500)
  root.addEventListener('transitionend', release)
}

onMounted(() => {
  void prepare()
  void weather.ensureLoaded()
  window.addEventListener('resize', resize)
  motion.addEventListener('change', preference)
  document.addEventListener('visibilitychange', visibility)
  chatter = window.setInterval(async () => {
    if (busy() || petEnv.dialogActive || bubble.visible.value || await offerNews()) return
    if (!busy() && !bubble.visible.value && questions.canAskNow() && Math.random() < .32) ask(false)
  }, 28000)
})
onBeforeUnmount(() => {
  controller.abort()
  clearInterval(chatter)
  clearTimeout(speechEnd)
  closeQuestion()
  bubble.hide()
  window.removeEventListener('resize', resize)
  motion.removeEventListener('change', preference)
  document.removeEventListener('visibilitychange', visibility)
  retireActor()
})
</script>

<template>
  <div class="fixed nichika-pet select-none" :class="{ 'pet-collapsing': petEnv.isCollapsing, dragging }"
    :style="{ left: pos.x+'px', bottom: '0px', width: W+'px', height: H+'px', '--figure-h': H*scale+'px', '--pet-y': pos.y+'px', '--pet-x': pos.x+'px' }">
    <button v-if="unavailable" type="button" class="recover rounded-lg border bg-popover px-3 py-2 text-sm"
      @click="petEnv.activePetType = 'static'">日花加载失败，切回普瑞赛斯</button>
    <button v-show="!unavailable" type="button" class="figure" aria-label="七草日花" aria-haspopup="menu"
      :class="{ 'cursor-grab': !dragging, 'cursor-grabbing': dragging }"
      :style="{ transform: 'scale(' + scale + ')', transformOrigin: pos.origin + ' bottom',
        pointerEvents: pos.interactive && active ? 'auto' : 'none' }"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up"
      @click.stop="!$event.detail && poke()" @contextmenu.prevent="context" @dragstart.prevent>
      <img v-if="still" src="/assets/welcome/preview.png" alt="" @error="previewFailed = true" />
      <canvas ref="canvas" :class="{ drawn: !!actor && !still }" @webglcontextlost="useStill"></canvas>
    </button>
    <SpeechBubble :visible="bubble.visible.value" :mode="bubble.mode.value" :text="bubble.text.value"
      :original="bubble.original.value" :translation="bubble.translation.value" :emoji="bubble.emoji.value"
      :emoji-label="bubble.emojiLabel.value" :placement="placement"
      :vertical-offset="H * (1 - .88 * scale)" :horizontal-offset="W * (1 - .9 * scale)" />
    <QuestionBubble :visible="asking && !!question" :question-text="question?.personas.nichika ?? ''"
      :input-type="question?.inputType" :choices="question?.choices ?? []" :placeholder="question?.placeholder"
      :icon-name="question?.icon" :max-length="question?.maxLength" :permanent-reject="question?.allowPermanentReject"
      :recommendation-category="recommendation.category.value" :recommendation-state="recommendation.state.value"
      placement="top"
      @activity="writing = true" @submit="respond" @recommend="recommendation.recommend"
      @reject="closeQuestion('reject')" @close="closeQuestion('ignore')" />
    <ContextMenu :show="menu" v-bind="point" :items="items" @close="menu = false" />
  </div>
</template>

<style scoped>
.nichika-pet { pointer-events: none !important; transform-origin: center bottom; }
/* The parent owns opacity and scale during switches and home collapse. */
.nichika-pet:not(.dragging, .pet-fade-enter-active, .pet-fade-leave-active, .pet-collapsing) {
  transition: left .28s ease-out;
}
/* Keep the fallback beside the gesture toggle, even after a horizontal drag. */
.recover {
  position: absolute;
  left: calc(100vw - var(--pet-x) - 4.5rem);
  bottom: 2.5rem;
  translate: -100% 0;
  width: max-content;
  pointer-events: auto;
}
.nichika-pet :deep(.question-cloud-wrapper) {
  left: clamp(calc(140px - var(--pet-x)), 50%, calc(100vw - var(--pet-x) - 140px));
}
.nichika-pet :deep(.question-cloud-wrapper.place-top) {
  top: auto !important;
  bottom: min(calc(var(--figure-h) + 6px), calc(100% + var(--pet-y) - min(230px, 95dvh)));
}
.nichika-pet :deep(.cloud-expanded) { max-height: min(220px, 90dvh); overflow: auto; }
.figure {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background: transparent;
  padding: 0;
  border: none;
  touch-action: none;
  transition: transform .28s ease-out;
  clip-path: polygon(12% 0, 88% 0, 88% 23%, 115% 45%, 115% 100%, -15% 100%, -15% 45%, 12% 23%);
}
.figure canvas, .figure img {
  position: absolute; top: 0; left: 50%; translate: -50% 0; width: 184%; max-width: none; height: 100%; object-fit: contain;
  pointer-events: none; opacity: 0; transition: opacity .25s;
  mask-image: linear-gradient(black 93%, transparent 100%);
}
.figure .drawn, .figure img { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .nichika-pet:not(.dragging), .figure, .figure canvas { transition: none; }
}
</style>
