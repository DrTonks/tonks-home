<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch } from 'vue'
import { createPetState, W, H, TURN_FRAME_PATH, FRAMES } from './pet/state'
import { useWakeGlance } from './pet/useWakeGlance'
import { usePetAutonomy } from './pet/usePetAutonomy'
import { usePetWalk } from './pet/usePetWalk'
import { hairClip } from './pet/petHair'
import { usePetCore } from './pet/usePetCore'
import { usePetSinging } from './pet/usePetSinging'
import { usePetTurn } from './pet/usePetTurn'
import SpeechBubble from './pet/SpeechBubble.vue'
import { usePanelSpeaker } from './pet/usePanelSpeaker'
import { useIdleNews } from './pet/useIdleNews'
import { useSpeechBubble } from './pet/useSpeechBubble'
import { usePetPlacement } from './pet/usePetPlacement'
import { findReaction, reactionPicker } from '@/lib/petReactions'
import { usePetReactions } from '@/composables/usePetReactions'
import { usePetLyrics } from './pet/usePetLyrics'
import ContextMenu from './ContextMenu.vue'
import type { ContextMenuItem } from './ContextMenu.vue'
import { balanceItem, petSwitchItems } from './pet/switchItems'
import { MessagesSquare, Video, Radio } from 'lucide-vue-next'
import { usePriestessCameo } from './pet/usePriestessCameo'
import { usePriestessPhone } from './pet/usePriestessPhone'
import {
  Switch,
  InfoFilled,
  Notebook,
  Setting,
  Sunny,
  MessageBox,
} from '@element-plus/icons-vue'
import { usePetEnvStore } from '@/stores/petEnv'
import { useAdminStore } from '@/stores/admin'
import stopLines from '@/data/pet-perch.json'
import { usePanelVisit } from './pet/usePanelVisit'
import { findPerch, perchPosition, type Edge } from './pet/perch'
import SeatedBoots from './pet/SeatedBoots.vue'
import dialogue from '@/data/pet-dialogue.json'
import questionsData from '@/data/pet-questions.json'
import QuestionBubble from './pet/QuestionBubble.vue'
import CelebrationEffect from './pet/CelebrationEffect.vue'
import MemoryNotebook from './pet/MemoryNotebook.vue'
import DevQuestionPanel from './pet/DevQuestionPanel.vue'
import RecommendationManager from './pet/RecommendationManager.vue'
import { usePetMemory } from '@/composables/usePetMemory'
import { usePetQuestions, type PetQuestion } from '@/composables/usePetQuestions'
import { usePetQuestionResponder } from '@/composables/usePetQuestionResponder'
import { usePetRecommendation } from '@/composables/usePetRecommendation'
import { useSpecialDate } from '@/composables/useSpecialDate'
import { useWeatherVisitor, type WeatherIcon } from '@/composables/useWeatherVisitor'
import WeatherBubble from './pet/WeatherBubble.vue'

const emit = defineEmits<{ rage: []; rageStart: []; balances: [] }>()
const props = defineProps<{ guestStart?: { x: number; y: number } }>()
const state = createPetState()
// Entry coordinates only. Dragging and walking own position after mount.
if (props.guestStart) state.pos.value = { ...props.guestStart }
let disposed = false
const petRef = ref<HTMLElement | null>(null)
const petEnv = usePetEnvStore()
const resident = computed(() => petEnv.activePetType === 'static')
const adminStore = useAdminStore()
const allQs = questionsData as PetQuestion[]

// Canvas 预渲染 turnside 镜像 → 静态图，避免 CSS scaleX(-1) 的纹理闪帧
const mirroredTurnSrc = ref(TURN_FRAME_PATH)
const mirrorReady = ref(false)
const mirrorTurn = computed(() => state.showFrame.value === TURN_FRAME_PATH &&
  state.turnDirection.value === 'left' && mirrorReady.value)
const frameClip = computed(() => hairClip(state.showFrame.value, mirrorTurn.value))
let turnImage: HTMLImageElement | undefined
onMounted(() => {
  const img = new Image()
  turnImage = img
  img.src = TURN_FRAME_PATH
  img.onload = () => {
    if (disposed) return
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext('2d')!
    ctx.translate(c.width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(img, 0, 0)
    mirroredTurnSrc.value = c.toDataURL()
    mirrorReady.value = true
  }
})

// Turn — 鼠标跟踪系统（退出时恢复日常计时器）
const turn = usePetTurn(state, (resetIdle = true) => {
  if (resetIdle) core.resetIdleTimers()
  core.scheduleBlink()
  core.scheduleAction()
}, (now, cooling, approach) => autonomy.check(now, cooling, approach), () => autonomy.pointerMoved(),
  () => petEnv.dialogActive || pixelAway.value)

// Core — 日常动画 + 情绪 + 拖拽 + 粒子
const core = usePetCore(
  state,
  petRef,
  (e) => (e === 'rage' ? emit('rage') : emit('rageStart')),
  () => singing.tryResumeSinging(),
)

// Singing — 唱歌状态机（退出时恢复 core 日常计时器）
const singing = usePetSinging(state, () => {
  core.resetIdleTimers()
  core.scheduleBlink()
  core.scheduleAction()
})

// ===== 对话气泡 =====
const bubble = useSpeechBubble()
const reactions = usePetReactions('static', bubble)
// moved becomes true only after the existing drag threshold (4px); a press/click is not a drag.
watch(() => state.moved.value, (moved) => {
  if (moved) bubble.cancelPendingReaction()
}, { flush: 'sync' })

// ===== 记忆与提问系统 =====
const memory = usePetMemory()
const { allowed: phoneAllowed, chatAllowed, phone, visible: phoneVisible, open: openPhone, close: closePhone,
  mounted: phoneMounted, offered: phoneOffered, canPresent: canPresentPhone, PhoneScreen } = usePriestessPhone({
  birthday: memory.isBirthdayToday,
  busy: () => walkBlocked() || ctxMenuShow.value || bubble.visible.value || state.dragging.value ||
    state.rageActive.value || state.mood.value !== 'idle' || !!state.singingState.value ||
    state.walking.value || state.tracking.value || walk.pending.value || wakeGlance.active.value || rising.value,
  failed: () => bubble.say('手机暂时打不开，稍后再试吧。'),
})
const humanShown = ref(false)
const pixelAway = computed(() => phoneVisible.value || humanShown.value)
const questions = usePetQuestions(() => state.mood.value === 'sleep')
const specialDate = useSpecialDate()
const weatherVisitor = useWeatherVisitor()
const questionResponder = usePetQuestionResponder('static', dialogue, bubble, () => ({
  x: state.pos.value.x + W / 2,
  y: state.pos.value.y + H / 2,
}))

// 唱歌时的歌词/音符模式（按播放进度驱动同一个气泡）
const lyrics = usePetLyrics(state, bubble)

const { placement } = usePetPlacement(state.pos, W, H)

function pick(arr: string[]): string {
  return arr.length ? arr[Math.floor(Math.random() * arr.length)] : ''
}

// 能否说"闲聊"话（点击/空闲/问候/转身）——紧张的威胁态不闲聊
const readingDiary = () => petEnv.dialogPanel?.dataset.petPanel === 'diary'
function canDailyTalk(inPanel = false): boolean {
  return (
    resident.value && !petEnv.nichikaOnStage &&
    !pixelAway.value &&
    !state.singingState.value &&
    !state.walking.value &&
    !state.rageActive.value &&
    state.mood.value !== 'sleep' && !wakeGlance.active.value &&
    state.mood.value !== 'threat' &&
    !bubble.isMusicMode() &&
    (inPanel || (!readingDiary() && !questions.isActive.value && !weatherBubbleVisible.value))
  )
}

// 能否说"情绪"台词——含威胁态（专属情绪句），只挡唱歌/暴走/歌词/提问
function canEmotionTalk(): boolean {
  return (
    !pixelAway.value &&
    !state.singingState.value &&
    !state.rageActive.value &&
    !bubble.isMusicMode() &&
    !questions.isActive.value
  )
}

// 进页面按时段问候
const canGreet = () => resident.value && !pixelAway.value && !petEnv.isMusicPlaying &&
  !petEnv.nichikaOnStage && !readingDiary() && !bubble.visible.value
function greet() {
  if (!canGreet()) return
  const h = new Date().getHours()
  const slot =
    h < 5 ? 'night' : h < 11 ? 'morning' : h < 18 ? 'afternoon' : h < 23 ? 'evening' : 'night'
  reactions.sayLocal('greeting', pick(dialogue.greeting[slot as keyof typeof dialogue.greeting]))
}

// A drop may replace its own drag protest, never a greeting, song or conversation.
let dragReaction = -1
// 情绪变化时说对应情绪的台词（含 threat；空句类自动跳过）
watch(
  () => state.mood.value,
  (m) => {
    if (!canEmotionTalk()) return
    // 威胁：激怒是重要时刻，强制打断当前气泡
    if (m === 'threat') {
      reactions.sayLocal('threat', pick(dialogue.threat), true)
      return
    }
    // 其它情绪：上一个气泡还在显示则不打断（等它说完，再配合结束冷却）
    if (bubble.visible.value) return
    if (m === 'happy') reactions.sayLocal('happy', pick(dialogue.happy))
    else if (m === 'angry') {
      reactions.sayLocal('angry', pick(dialogue.angry))
      if (state.dragging.value && state.moved.value && bubble.visible.value) dragReaction = bubble.revision.value
    }
    else if (m === 'cry') reactions.sayLocal('cry', pick(dialogue.cry))
    else if (m === 'sleep') reactions.sayLocal('sleep', pick(dialogue.sleep))
  },
)

// 一次性转身（转头看鼠标、非跟踪态）时说一句（doTurn 本就是静止 10s 才触发的低频事件）
watch(
  () => state.turnDirection.value,
  (dir, prev, onCleanup) => {
    if (!dir || prev || state.tracking.value || bubble.visible.value || !canDailyTalk()) return
    // One cue per stationary glance, not per stride. Leave the 3–5s wait intact.
    if (autonomy.canApproach()) {
      const image = reactionPicker.reply('static', 'quiet_think')
      if (image && bubble.sayReply({
        text: '', image, imageOnlyMs: 1800,
        onImageShown: () => reactionPicker.mark(image),
      })) {
        const cue = bubble.revision.value
        onCleanup(() => {
          if (bubble.revision.value === cue) bubble.hide()
        })
      }
      return
    }
    if (Math.random() < 0.6) reactions.sayLocal('turn', pick(dialogue.turn))
  },
)

let idleTalkTimer: ReturnType<typeof setInterval> | null = null
let greetTimer: ReturnType<typeof setTimeout> | null = null
let questionTimer: ReturnType<typeof setInterval> | null = null

// 点击路由：唱歌模式出音符；日常模式进 core
function handleClick(e: MouseEvent) {
  if (state.rageActive.value) return
  // 拖拽后的伪点击：交给 core 检测并清 moved 标志，不触发任何点击反应/气泡
  if (state.moved.value) {
    core.handleClick(e)
    return
  }
  state.clickScale.value = true
  state.tasks.later(() => {
    state.clickScale.value = false
  }, 300)
  if (state.singingState.value) {
    singing.spawnSingingNotes(5)
    return
  }
  // 点击的说话反馈交给情绪变化：core 改 mood → watch(mood) 说对应情绪句/表情（不再单独用 click 句库）
  core.handleClick(e)
}

// 外部激怒（中指手势等）：进 threat 约 1 秒后直接暴怒（emit rage）
let provokeTimer: ReturnType<typeof setTimeout> | null = null
function provoke() {
  if (pixelAway.value || state.rageActive.value) return
  if (state.singingState.value) singing.stopAllSinging()
  if (state.mood.value === 'sleep') {
    core.stopSleepZs()
    state.sleepZs.value = []
  }
  state.mood.value = 'threat'
  state.showFrame.value = FRAMES.threat
  if (provokeTimer) clearTimeout(provokeTimer)
  provokeTimer = setTimeout(() => {
    if (state.mood.value === 'threat' && !state.rageActive.value) core.startRage()
  }, 1000)
}
defineExpose({
  provoke, signal,
  getCenter: () => ({ x: state.pos.value.x + walk.offsetX() + W / 2, y: state.pos.value.y + walk.offsetY() + H / 2 }),
})

// ===== 右键菜单 =====
const showNotebook = ref(false)
const showDevPanel = ref(false)
const showRecommendations = ref(false)
// 天气气泡状态
const weatherBubbleVisible = ref(false)
const weatherBubbleData = ref<ReturnType<typeof weatherVisitor.getWeatherData>>(null)
const weatherCareText = ref('')
const ctxMenuShow = ref(false)
const ctxMenuX = ref(0)
const ctxMenuY = ref(0)
const introPlaying = ref(false)
const walkBlocked = (panel = false) => (!panel && (petEnv.dialogActive || questions.isActive.value ||
  weatherBubbleVisible.value || bubble.isMusicMode() || showNotebook.value || showDevPanel.value ||
  showRecommendations.value)) || petEnv.isCollapsing ||
  specialDate.isCelebrating.value || introPlaying.value || pixelAway.value
const walk = usePetWalk(
  state,
  walkBlocked,
  (kind) => {
    if (kind === 'interlude') return singing.putAwayMic()
    // A cursor step belongs to the current glance. Keep its one-shot listener
    // so even a movement during a step enters normal tracking immediately.
    if (kind !== 'cursor') turn.resetMouseTracking()
    core.pauseForWalk(kind === 'cursor')
    // A spontaneous walk is not user activity. Keep the original cry/sleep deadlines.
    if (!kind) core.resetIdleTimers()
  },
  () => {
    if (disposed) return
    core.scheduleBlink()
    core.scheduleAction()
  },
  () => bubble.say('走路的图片还没准备好，稍后再试试吧。'),
  () => turnImage,
  () => { if (!disposed) singing.takeMic() },
)
const autonomy = usePetAutonomy(state, walk, lyrics,
  () => walkBlocked() || ctxMenuShow.value || bubble.visible.value,
)
// Only the bubble opened by a background click turns the next click into
// a summons. A scheduled glance or another conversation owns its own bubble.
let curiousRevision = -1
let curiousTimer: ReturnType<typeof setTimeout> | undefined
function clearCuriosity() {
  clearTimeout(curiousTimer)
  if (bubble.visible.value && bubble.revision.value === curiousRevision) bubble.hide()
  curiousRevision = -1
}
function signalBlocked() {
  return disposed || document.hidden || pixelAway.value || ctxMenuShow.value || petEnv.isMusicPlaying ||
    !!document.querySelector('dialog[open],[role="dialog"][data-state="open"]')
}
const wakeGlance = useWakeGlance(state, walk, signalBlocked, () => {
  if (disposed) return
  core.scheduleBlink()
  core.scheduleAction()
})
function signal(x: number, y: number, double: boolean) {
  clearTimeout(curiousTimer)
  const curious = bubble.visible.value && bubble.revision.value === curiousRevision
  // Sleep itself blocks the normal walking path. All other locks still apply.
  if (double && (state.mood.value === 'sleep' || wakeGlance.active.value)) {
    if (signalBlocked() || walkBlocked() || state.dragging.value ||
        state.singingState.value || state.rageActive.value) return false
    clearCuriosity()
    bubble.hide()
    wakeUp()
    wakeGlance.look(x, y)
    return true
  }
  const available = () => !wakeGlance.active.value && !walk.busy.value && !signalBlocked()
  if (!available()) return false
  if (double || curious) {
    clearCuriosity()
    walkAfterStanding({ x, y })
    return true
  }
  const idle = () => available() && !state.tracking.value && !state.walking.value &&
    !walk.pending.value && !bubble.visible.value && !state.turnDirection.value
  if (idle()) curiousTimer = setTimeout(() => {
    if (!idle()) return
    // Deliberate clicks are independent of the random idle sticker history.
    const image = findReaction('static', 'quiet_think')
    if (image && bubble.sayReply({ text: '', image, imageOnlyMs: 1950 }, false, true)) {
      curiousRevision = bubble.revision.value
    }
  }, 540)
  return false
}
onMounted(() => document.addEventListener('visibilitychange', clearCuriosity))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', clearCuriosity)
  clearCuriosity()
})

usePanelSpeaker({
  pet: 'static', bubble, panel: () => petEnv.dialogPanel, dragReaction: () => dragReaction,
  repositioning: () => rising.value || walk.automatic.value?.kind === 'panel',
  figure: () => petRef.value?.querySelector<HTMLImageElement>('.perch-body img'),
  busy: () => !canDailyTalk(true) || weatherBubbleVisible.value || petEnv.isMusicPlaying || state.mood.value !== 'idle' ||
    state.dragging.value || rising.value || walk.pending.value || petEnv.isCollapsing ||
    introPlaying.value || specialDate.isCelebrating.value,
}, () => resident.value)

const offerNews = useIdleNews('static', bubble, () =>
  disposed || state.mood.value !== 'idle' || !canDailyTalk() || state.dragging.value ||
  walkBlocked() || walk.pending.value || ctxMenuShow.value || petEnv.isMusicPlaying,
)

const { root: walkRoot, canvas: walkCanvas } = walk

const seated = state.seated
const rising = ref(false)
let chair: HTMLElement | undefined
let releaseTimer = 0
let queuedWalk: { x: number; y: number } | 'stroll' | undefined
function cancelQueuedWalk() {
  queuedWalk = undefined
}
function walkAfterStanding(target: NonNullable<typeof queuedWalk>) {
  if (seated.value) {
    // Keep only the latest destination through the same unfolding animation.
    queuedWalk = target
    standUp()
  } else if (target === 'stroll') void walk.start()
  else walk.summon(target)
}
function finishRise() {
  if (!rising.value) return
  const target = queuedWalk
  leaveSeat()
  if (target && !signalBlocked() && !walk.busy.value && !petEnv.isCollapsing)
    walkAfterStanding(target)
}
let nextStopLine = 0
type Stop = { card: HTMLElement; top: number; left: number; right: number }
let stops: Stop[] | undefined
let target: Stop | undefined
const seatHint = ref<{ left: string; top: string }>()
function mark(stop?: Stop) {
  if (target === stop) return
  target?.card.removeAttribute('data-perch')
  target = stop
  seatHint.value = stop ? { left: stop.left + 8 + 'px', top: stop.top + 8 + 'px' } : undefined
  if (stop) stop.card.dataset.perch = 'ready'
}
function leaveSeat() {
  cancelQueuedWalk()
  clearTimeout(releaseTimer)
  rising.value = false
  seated.value = false
  chair?.removeAttribute('data-perch')
  chair = undefined
}
function standUp() {
  if (!seated.value || rising.value) return
  clearTimeout(releaseTimer)
  chair?.removeAttribute('data-perch')
  chair = undefined
  rising.value = true
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finishRise()
  else releaseTimer = window.setTimeout(finishRise, 500) // Fallback if animationend is skipped.
}
function restOnCard() {
  if (!seated.value || rising.value) return
  clearTimeout(releaseTimer)
  releaseTimer = window.setTimeout(standUp, 50_000)
}
function cancelSeat() {
  mark()
  stops = undefined
  leaveSeat()
}
watch(() => petEnv.dialogActive, active => {
  if (active) {
    ctxMenuShow.value = false
    cancelQueuedWalk()
    mark()
    stops = undefined
    standUp()
    walk.stop()
    if (state.tracking.value || state.t.turnOneShot) {
      turn.resetMouseTracking()
      core.scheduleBlink()
      core.scheduleAction()
    }
  }
  state.c.hasPointer = false
  state.c.mouseLastMove = performance.now()
})
onMounted(() => {
  window.addEventListener('resize', cancelSeat)
  document.addEventListener('visibilitychange', cancelQueuedWalk)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', cancelSeat)
  document.removeEventListener('visibilitychange', cancelQueuedWalk)
  cancelSeat()
})
watch([state.walking, state.turnDirection, state.rageActive, () => petEnv.isCollapsing], values => {
  if (values.some(Boolean)) cancelSeat()
})
function readStops(panel: HTMLElement | null): Stop[] {
  const cards = panel ? [panel] : document.querySelectorAll<HTMLElement>('[data-pet-stop] .region-inner.visible .card-3d')
  return Array.from(cards, card => {
    const { top, left, right } = card.getBoundingClientRect()
    return { card, top, left, right }
  })
}
function drag(e: PointerEvent) {
  core.onPointerMove(e)
  if (!state.dragging.value || !state.moved.value || petEnv.isCollapsing) return
  if (!stops) {
    visit.cancel()
    standUp()
    // Read layout once for this drag, never per pointermove.
    stops = readStops(petEnv.dialogPanel)
  }
  const { x, y } = state.pos.value
  mark(findPerch(stops, x, y))
}
function release(e: PointerEvent) {
  const dropped = state.dragging.value && state.moved.value && e.type === 'pointerup'
  core.onPointerUp()
  const stop = target
  mark()
  stops = undefined
  if (!dropped || !stop || !stop.card.isConnected || petEnv.isCollapsing ||
      (petEnv.dialogActive && stop.card !== petEnv.dialogPanel)) return
  const edge = stop.card.getBoundingClientRect()
  if (Math.abs(edge.top - stop.top) > 12 || !findPerch([edge], state.pos.value.x, state.pos.value.y)) return
  walk.finishForSeat()
  if (state.walking.value) return
  const panel = petEnv.dialogPanel
  // Keep the panel's top-right close control usable after a manual drop.
  const x = panel ? Math.min(state.pos.value.x, edge.right - W - 48) : state.pos.value.x
  sitOn(stop.card, edge, perchPosition(edge, x, window.innerWidth))
}
const visit = usePanelVisit(state, walk, () => petEnv.dialogPanel, standUp, sitOn, () => walkBlocked(true))
// Try once per resting position. A singing frame change must neither restart
// the delay nor seat the pet again after the rest.
let lastSeat: typeof state.pos.value | undefined
watch(() => {
  if (state.dragging.value || state.walking.value || walk.pending.value || seated.value ||
      petEnv.dialogActive || walkBlocked(true) || ctxMenuShow.value || state.rageActive.value ||
      state.mood.value !== 'idle' || state.turnDirection.value || state.tracking.value ||
      questions.isActive.value || weatherBubbleVisible.value || showNotebook.value ||
      showDevPanel.value || showRecommendations.value || wakeGlance.active.value) return null
  return state.pos.value
}, (spot, _, cleanup) => {
  if (!spot || spot === lastSeat || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const timer = window.setTimeout(() => {
    if (document.hidden || spot !== state.pos.value) return
    const stop = findPerch(readStops(null), spot.x, spot.y)
    if (stop) sitOn(stop.card, stop, perchPosition(stop, spot.x, window.innerWidth))
  }, 2600 + Math.random() * 1400)
  cleanup(() => clearTimeout(timer))
}, { immediate: true, flush: 'post' })

function sitOn(card: HTMLElement, edge: Edge, seat: ReturnType<typeof perchPosition> | null) {
  if (!seat || !card.isConnected || Math.abs(edge.top - card.getBoundingClientRect().top) > 12) return
  clearTimeout(releaseTimer)
  rising.value = false
  const style = walkRoot.value?.style
  style?.setProperty('--seat-delta', state.pos.value.y - seat.y + 'px')
  style?.setProperty('--seat-x', state.pos.value.x - seat.x + 'px')
  style?.setProperty('--seat-y', seat.shift + 'px')
  style?.setProperty('--seat-scale', String(seat.scale))
  // Scale pivots around the lap. Move the voice with the head, keeping text full size.
  style?.setProperty('--voice-drop', seat.shift + H * .75 * (1 - seat.scale) + 'px')
  state.pos.value = { x: seat.x, y: seat.y }
  lastSeat = state.pos.value
  chair = card
  chair.dataset.perch = ''
  seated.value = true
  restOnCard()
  const key = chair.closest<HTMLElement>('[data-pet-stop]')?.dataset.petStop
  const now = performance.now()
  const free = !bubble.visible.value || bubble.revision.value === dragReaction
  const lines = key && stopLines[key as keyof typeof stopLines]
  if (lines && lines.length && now >= nextStopLine && canDailyTalk() && free &&
      !walkBlocked() && bubble.say(pick(lines))) nextStopLine = now + 20_000
}

function grab(e: PointerEvent) {
  cancelQueuedWalk()
  dragReaction = -1
  walk.stop()
  wakeGlance.end()
  if (state.t.turnOneShot) turn.resetMouseTracking()
  if (e.button === 0) {
    restOnCard()
    core.onPointerDown(e)
  }
}

// Do not use walkBlocked() for the ongoing visit. It includes pixelAway
// itself, so the portrait would dismiss itself the moment it became visible.
const visitLeft = computed(() => state.pos.value.x + W / 2 < window.innerWidth / 2)
const canVisit = () => resident.value && !petEnv.isCollapsing && !petEnv.dialogActive &&
  !petEnv.petModal && !petEnv.nichikaOnStage && !petEnv.nichikaInteracting &&
  !petEnv.isMusicPlaying && !state.singingState.value && !petEnv.isQuestionActive &&
  !questions.isActive.value && !showNotebook.value && !showDevPanel.value && !showRecommendations.value &&
  !specialDate.isCelebrating.value && !introPlaying.value && !state.rageActive.value &&
  !state.dragging.value && !state.walking.value && !wakeGlance.active.value && !rising.value
const { Cameo, mounted: visiting, ready: showHuman, dismiss: endVisit, preview } =
  usePriestessCameo(humanShown, canVisit, () => !ctxMenuShow.value && !bubble.visible.value &&
    !weatherBubbleVisible.value && state.mood.value === 'idle' && !state.tracking.value &&
    !state.turnDirection.value && !seated.value && !walk.pending.value && state.action.value === 'idle')

// Suspend the pixel layer only after the phone opens or the first human frame
// has rendered. Keep its position, including any seat, throughout the visit.
watch(pixelAway, visible => {
  state.c.hasPointer = false
  state.c.mouseLastMove = performance.now()
  if (visible) {
    clearCuriosity()
    cancelQueuedWalk()
    clearTimeout(releaseTimer)
    if (state.tracking.value || state.t.turnOneShot) turn.resetMouseTracking()
    if (!bubble.isMusicMode()) bubble.hide()
    weatherBubbleVisible.value = false
  } else restOnCard()
  core.setSuspended(visible)
})

const ctxMenuItems = computed<ContextMenuItem[]>(() => {
  const items = petSwitchItems(petEnv, !!state.singingState.value)
  if (chatAllowed.value) {
    const disabled = !!phone.value || petEnv.isQuestionActive || petEnv.nichikaInteracting || state.rageActive.value ||
      state.mood.value === 'threat' || rising.value || state.dragging.value || state.walking.value ||
      specialDate.isCelebrating.value || introPlaying.value || showNotebook.value ||
      showDevPanel.value || showRecommendations.value
    items.push({ label: '自由聊天', icon: MessagesSquare, action: () => openPhone('chat'), disabled })
    if (phoneAllowed.value) items.push({ label: '视频电话', icon: Video, action: () => openPhone('dial'), disabled })
  }
  if (import.meta.env.DEV) items.push({
    label: '预览人形彩蛋', icon: Radio, disabled: !canVisit(),
    action: () => { wakeUp(); preview() },
  })
  items.push({
    label: walk.pending.value ? '准备中…' : walk.steps.value ? '散散步' : '空间不足',
    icon: Switch,
    action: () => walkAfterStanding('stroll'),
    disabled: walk.pending.value || walk.busy.value || !walk.steps.value || state.walking.value,
  })
  items.push({
    label: '关于我？',
    icon: InfoFilled,
    action: () => playIntro(),
    disabled: !!state.singingState.value,
  })
  items.push({
    label: '今日天气',
    icon: Sunny,
    action: () => showWeatherBubble(),
    disabled: !!state.singingState.value,
  })
  items.push({
    label: '查看记忆',
    icon: Notebook,
    action: () => {
      showNotebook.value = true
    },
  })
  if (adminStore.isLoggedIn) {
    items.push(balanceItem(() => emit('balances')))
    items.push({
      label: '推荐收件箱',
      icon: MessageBox,
      action: () => {
        showRecommendations.value = true
      },
    })
    items.push({
      label: '调试提问',
      icon: Setting,
      action: () => {
        showDevPanel.value = true
      },
    })
  }
  return items
})

function onContextMenu(e: MouseEvent) {
  if (!resident.value || petEnv.dialogActive || petEnv.petModal) return e.preventDefault()
  cancelQueuedWalk()
  walk.stop()
  // Warm only when the switch menu is requested. Actual initialization stays in Live2DPet.
  void import('pixi.js').catch(() => {})
  bubble.cancelPendingReaction()
  e.preventDefault()
  ctxMenuX.value = e.clientX
  ctxMenuY.value = e.clientY
  ctxMenuShow.value = true
}

/** 唤醒桌宠：从 sleep/cry/threat 回到 idle，重置闲置计时器。幂等，idle 时调用无副作用。 */
function wakeUp() {
  if (state.mood.value === 'sleep' || state.mood.value === 'cry') {
    core.stopSleepZs()
    state.sleepZs.value = []
    core.resetIdleTimers() // 内部：cry/sleep → idle + scheduleBlink + scheduleAction
  }
  if (state.mood.value === 'threat') {
    state.mood.value = 'idle'
    state.showFrame.value = FRAMES.idle
    core.resetIdleTimers()
  }
}

/** 播放介绍句序列（右键"关于桌宠"触发） */
function playIntro() {
  if (introPlaying.value) return // B19: 重入守卫
  const sentences = dialogue.intro
  if (!sentences?.length) return
  wakeUp()
  introPlaying.value = true
  let i = 0
  function next() {
    if (i >= sentences.length) {
      introPlaying.value = false
      return
    }
    bubble.say(sentences[i], true)
    i++
    const s = sentences[i - 1]
    const typeMs = s.length * 45
    const thinkMs = s.length >= 4 ? 140 * s.length : 0
    state.tasks.later(next, thinkMs + typeMs + 2000)
  }
  next()
}

// ===== 提问事件处理 =====
function onQuestionSubmit(answer: string, recommended = false) {
  const q = questions.currentQuestion.value
  if (q) {
    wakeUp() // 任何回答都是主动交互，唤醒桌宠
    const submitted = questions.submitAnswer(q, answer)
    questions.dismiss()
    petEnv.isQuestionActive = false
    void questionResponder.respond(q, submitted, recommended ? '谢谢，已经收到推荐。' : '')
  } else {
    questions.dismiss()
    petEnv.isQuestionActive = false
  }
}

const recommendation = usePetRecommendation(
  () => questions.currentQuestion.value?.id,
  () => memory.getValue('user_name'),
  () => weatherVisitor.getLocationData()?.city || null,
  onQuestionSubmit,
)

function onQuestionReject() {
  const q = questions.currentQuestion.value
  if (q) {
    questions.rejectCurrent(q)
  }
  questions.dismiss()
  petEnv.isQuestionActive = false
}

function onQuestionClose() {
  const q = questions.currentQuestion.value
  if (q?.replyMode === 'action') questionResponder.dismissAction(q)
  questions.dismiss()
  petEnv.isQuestionActive = false
}

// ===== 调试面板回调 =====
function onDevTriggerQuestion(qId: string) {
  const q = allQs.find((q) => q.id === qId)
  if (!q || petEnv.isQuestionActive || state.mood.value === 'sleep') return
  if (q.kind === 'memory' && q.key && memory.hasMemory(q.key)) return
  if (memory.isRejected(qId)) memory.unrejectQuestion(qId)
  bubble.hide()
  questions.currentQuestion.value = questions.hydrateQuestion(q)
  questions.isActive.value = true
  petEnv.isQuestionActive = true
}

function onDevTriggerMemory() {
  const memLine = memory.pickMemoryLine(dialogue.memory)
  if (memLine) bubble.say(memLine, true)
}

function onDevTriggerWeather(icon: string, desc: string, temp: number, tMin: number, tMax: number) {
  const city = weatherVisitor.getLocationData()?.city || '模拟城市'
  // 模拟心知天气码（用于 weatherCode 字段，图标由 icon 参数直接指定）
  const mockCode: Record<string, number> = {
    sunny: 0,
    'partly-cloudy': 4,
    cloudy: 3,
    rain: 14,
    shower: 10,
    snow: 21,
    thunder: 11,
    fog: 30,
  }
  const wCode = mockCode[icon] ?? 2
  weatherBubbleData.value = {
    icon: icon as WeatherIcon,
    temp,
    desc,
    city,
    weatherCode: wCode,
    tomorrow: { icon: icon as WeatherIcon, tempMin: tMin, tempMax: tMax, desc, weatherCode: wCode },
  }
  weatherCareText.value = weatherVisitor.pickWeatherCareLine(
    (dialogue as Record<string, unknown>).weather_talk as Record<string, string[]> | undefined,
  )
  weatherBubbleVisible.value = true
  bubble.hide()
  console.log('[DesktopPet] 模拟天气气泡:', weatherBubbleData.value)
}

// ===== 天气气泡 =====
async function showWeatherBubble() {
  wakeUp() // B1: 先唤醒
  if (!weatherVisitor.getWeatherData()) {
    bubble.say('正在查询天气…', true)
    await weatherVisitor.ensureLoaded()
    if (disposed || pixelAway.value) return
  }
  const data = weatherVisitor.getWeatherData()
  if (!data) {
    bubble.say('天气数据获取失败…请稍后再试', true)
    return
  }
  console.log('[DesktopPet] showWeatherBubble 数据:', data)
  weatherBubbleData.value = data
  weatherCareText.value = weatherVisitor.pickWeatherCareLine(
    (dialogue as Record<string, unknown>).weather_talk as Record<string, string[]> | undefined,
  )
  weatherBubbleVisible.value = true
  bubble.hide() // 互斥
}

function onWeatherBubbleClose() {
  weatherBubbleVisible.value = false
}

// 其他气泡出现时自动关闭天气气泡（防止重叠覆盖）
watch(
  () => bubble.visible.value,
  (v) => {
    if (v) weatherBubbleVisible.value = false
  },
)

// 同步暴怒状态到 petEnv（阻挡切换）
watch(
  () => state.rageActive.value,
  (v) => {
    petEnv.isRageActive = v
  },
)

let initialized = false
onMounted(() => {
  turn.startMouseSystem()
  // A duet guest can become the resident without being remounted.
  watch(resident, selected => {
    if (selected && !initialized) void initResident()
  }, { immediate: true })
})

async function initResident() {
  initialized = true
  if (import.meta.env.DEV && !petEnv.isMusicPlaying) {
    const debugQuestionId = new URLSearchParams(window.location.search).get('pet_question')
    if (debugQuestionId) state.tasks.later(() => onDevTriggerQuestion(debugQuestionId), 1_000)
  }

  // 特殊日期检测（生日等）—— 最高优先级，覆盖一切
  const isSpecialDay = !petEnv.isMusicPlaying && specialDate.checkToday(bubble, '生日快乐。')

  if (!isSpecialDay && !petEnv.isMusicPlaying) {
    // === 每日天气首屏 ===
    if (!weatherVisitor.isDailyWeatherShown()) {
      await weatherVisitor.ensureLoaded()
      if (disposed) return
      const wData = weatherVisitor.getWeatherData()
      if (wData && canGreet()) {
        weatherBubbleData.value = wData
        weatherCareText.value = weatherVisitor.pickWeatherCareLine(
          (dialogue as Record<string, unknown>).weather_talk as
            Record<string, string[]> | undefined,
        )
        weatherBubbleVisible.value = true
        weatherVisitor.markDailyWeatherShown()
        // 7s 后关闭天气气泡并问候
        greetTimer = setTimeout(() => {
          weatherBubbleVisible.value = false
          greet()
        }, 7000)
      } else {
        // 天气获取失败 → 降级为正常问候
        greetTimer = setTimeout(greet, 1600)
      }
    } else {
      // === 今天已展示天气 → 正常流程（地址切换 + 按时段问候） ===
      const locPromise = weatherVisitor.ensureLoaded()
      const locationChanged = await Promise.race([
        locPromise.then(() => !disposed && weatherVisitor.hasLocationChanged()),
        new Promise<boolean>((r) => state.tasks.later(() => r(false), 1400)),
      ])
      if (disposed) return

      greetTimer = setTimeout(() => {
        if (!canGreet()) return
        if (locationChanged) {
          const line = weatherVisitor.pickLocationChangeLine(
            (dialogue as Record<string, unknown>).location_change as string[],
          )
          if (line) bubble.say(line, true)
        } else {
          greet()
        }
      }, 1600)
    }
  }

  // 空闲随机冒泡（仅真正 idle 时）
  idleTalkTimer = setInterval(async () => {
    if (document.hidden) return
    if (state.mood.value === 'idle' && canDailyTalk() && !bubble.visible.value) {
      if (await offerNews() || pixelAway.value || readingDiary() || bubble.visible.value) return
      // 30% 概率尝试触发记忆句
      if (Math.random() < 0.3) {
        const memLine = memory.pickMemoryLine(dialogue.memory)
        if (memLine) {
          bubble.say(memLine)
          return
        }
      }
      // 30% 概率尝试触发天气闲聊句（1.2 新增）
      if (Math.random() < 0.3) {
        const weatherLine = weatherVisitor.pickWeatherLine(
          (dialogue as Record<string, unknown>).weather_talk as
            Record<string, string[]> | undefined,
        )
        if (weatherLine) {
          bubble.say(weatherLine)
          return
        }
      }
      // 正常 idle 闲聊
      if (Math.random() < 0.8) {
        reactions.sayLocal('idle', pick(dialogue.idle))
      }
    }
  }, 28000)

  // 提问定时器（每 120s 尝试一次）
  questionTimer = setInterval(() => {
    if (document.hidden || petEnv.dialogActive) return
    if (petEnv.isQuestionActive || petEnv.nichikaInteracting || !questions.canAskNow()) return
    if (!canDailyTalk()) return
    if (bubble.visible.value) return
    const q = questions.pickQuestion()
    if (q) {
      bubble.hide()
      questions.isActive.value = true
      petEnv.isQuestionActive = true
    }
  }, 120_000)
}

onBeforeUnmount(() => {
  disposed = true
  wakeGlance.end()
  singing.stopAllSinging()
  bubble.hide()
  petEnv.isRageActive = false // B3: 暴怒中折叠时复位，防止永久锁死
  if (questions.isActive.value) petEnv.isQuestionActive = false
  if (idleTalkTimer) clearInterval(idleTalkTimer)
  if (greetTimer) clearTimeout(greetTimer)
  if (provokeTimer) clearTimeout(provokeTimer)
  if (questionTimer) clearInterval(questionTimer)
})
</script>

<template>
  <div
    ref="walkRoot"
    :inert="pixelAway"
    class="fixed z-50 select-none cursor-grab active:cursor-grabbing"
    :class="{ 'pet-collapsing': petEnv.isCollapsing }"
    :style="{
      left: `${state.pos.value.x}px`,
      top: `${state.pos.value.y}px`,
      width: `${W}px`,
      height: `${H}px`,
    }"
    @pointerdown="grab"
    @pointermove="drag"
    @pointerup="release"
    @pointercancel="release"
    @click="handleClick"
    @contextmenu="onContextMenu"
    @dragstart.prevent
  >
    <Teleport to="body">
      <span v-if="seatHint" class="seat-hint" :style="seatHint">松手坐下</span>
      <Cameo v-if="visiting" :shown="humanShown" :left="visitLeft"
        @ready="showHuman" @close="endVisit" />
      <PhoneScreen v-if="phone && (phone.mode === 'chat' ? chatAllowed : phoneAllowed)" v-bind="phone" character="priestess"
        :can-present="canPresentPhone" @vue:mounted="phoneMounted" @offered="phoneOffered" @close="closePhone" />
    </Teleport>
    <div class="drop-enter drop-layer">
      <div ref="petRef" class="desktop-figure relative !overflow-visible" :class="{ 'phone-away': pixelAway, 'signal-away': humanShown }">
        <!-- 对话气泡 -->
        <div class="seat-voice absolute inset-0 pointer-events-none z-[60]" :class="{ sitting: seated, rising }">
          <SpeechBubble :writer="bubble"
            :visible="bubble.visible.value"
            :mode="bubble.mode.value"
            :text="bubble.text.value"
            :original="bubble.original.value"
            :translation="bubble.translation.value"
            :emoji="bubble.emoji.value"
            :emoji-label="bubble.emojiLabel.value"
            :placement="placement"
          />
        </div>

        <!-- 提问云朵气泡 -->
        <QuestionBubble
          :visible="questions.isActive.value && !!questions.currentQuestion.value"
          :question-text="questions.currentQuestion.value?.personas.static ?? ''"
          :input-type="questions.currentQuestion.value?.inputType ?? 'text'"
          :choices="questions.currentQuestion.value?.choices ?? []"
          :placeholder="questions.currentQuestion.value?.placeholder ?? ''"
          :icon-name="questions.currentQuestion.value?.icon ?? 'User'"
          :max-length="questions.currentQuestion.value?.maxLength ?? 100"
          :recommendation-category="recommendation.category.value"
          :recommendation-state="recommendation.state.value"
          :permanent-reject="questions.currentQuestion.value?.allowPermanentReject ?? true"
          placement="top"
          :vertical-offset="60"
          @activity="core.resetIdleTimers(); restOnCard()"
          @submit="onQuestionSubmit"
          @recommend="recommendation.recommend"
          @reject="onQuestionReject"
          @close="onQuestionClose"
        />

        <!-- 天气气泡 -->
        <WeatherBubble
          :visible="weatherBubbleVisible"
          :weather-data="weatherBubbleData"
          :placement="placement"
          :care-text="weatherCareText"
          :vertical-offset="14"
          :horizontal-offset="8"
          @close="onWeatherBubbleClose"
        />

        <!-- 庆祝特效 -->
        <CelebrationEffect
          :visible="specialDate.isCelebrating.value"
          :pet-width="W"
          @complete="specialDate.isCelebrating.value = false"
        />
        <!-- 粒子 -->
        <span
          v-for="p in state.particles.value"
          :key="p.id"
          class="pet-particle absolute w-2.5 h-2.5 rounded-full pointer-events-none z-50"
          :style="{
            '--dx': `${p.dx}px`,
            '--dy': `${p.dy}px`,
            '--delay': `${p.delay}ms`,
            left: `${p.originX}px`,
            top: `${p.originY}px`,
          }"
        />
        <!-- 睡眠 Z -->
        <span
          v-for="z in state.sleepZs.value"
          :key="z.id"
          class="sleep-z absolute pointer-events-none z-50 select-none"
          :style="{ left: `${z.x}px`, top: `${z.y}px`, animationDelay: `${z.delay}ms` }"
        >
          {{ z.text }}
        </span>
        <!-- 唱歌音符 -->
        <span
          v-for="n in state.singingNotes.value"
          :key="n.id"
          class="singing-note absolute pointer-events-none z-50 select-none"
          :style="{
            left: `${n.x}px`,
            top: `${n.y}px`,
            '--hue': `${n.hue}`,
            animationDelay: `${n.delay}ms`,
          }"
        >
          {{ n.symbol }}
        </span>
        <!-- 桌宠本体 -->
        <span :class="state.clickScale.value ? 'click-bounce' : ''" class="inline-block">
          <span class="pet-breathe block" :class="{ sitting: seated, rising }" @animationend.self="finishRise">
            <canvas
              ref="walkCanvas"
              v-show="state.walking.value"
              width="150"
              height="226"
              class="pointer-events-none"
              :style="{ width: `${W}px`, height: `${H}px` }"
              aria-label="桌宠"
            />
            <span class="perch-body" v-show="!state.walking.value">
              <img
              :src="mirrorTurn ? mirroredTurnSrc : state.showFrame.value"
              alt="桌宠"
              class="pointer-events-none select-none"
              :style="{ width: `${W}px`, height: `${H}px`, objectFit: 'contain', clipPath: frameClip }"
              draggable="false"
            />
            </span>
            <SeatedBoots v-if="seated" :class="{ darkened: state.mood.value === 'threat' }" />
          </span>
        </span>
        <!-- 唱歌拖拽生气标记 -->
        <img
          v-if="state.singingAngry.value || wakeGlance.angry.value"
          src="/assets/pet/angry-icon.png"
          class="angry-mark absolute pointer-events-none z-50 select-none"
          alt="angry"
        />
      </div>
    </div>
    <!-- 右键菜单（移入 root div 内，消除多根节点 Transition 警告） -->
    <ContextMenu
      :items="ctxMenuItems"
      :x="ctxMenuX"
      :y="ctxMenuY"
      :show="ctxMenuShow"
      @close="ctxMenuShow = false"
    />

    <!-- 记忆笔记窗口 -->
    <MemoryNotebook :visible="showNotebook" @close="showNotebook = false" />

    <!-- 调试提问面板（仅管理员） -->
    <DevQuestionPanel
      :visible="showDevPanel"
      persona="static"
      :has-memories="memory.getFilledKeys().length > 0"
      :question-is-active="questions.isActive.value"
      @trigger-question="onDevTriggerQuestion"
      @trigger-memory="onDevTriggerMemory"
      @trigger-weather="onDevTriggerWeather"
      @close="showDevPanel = false"
    />

    <RecommendationManager :visible="showRecommendations" @close="showRecommendations = false" />
  </div>
</template>

<style scoped>
/* The outer layer handles walking and the initial drop. Keep their transforms
   and the current seat while the phone shows its own portrait. */
.desktop-figure.phone-away { opacity: 0; }
@media (prefers-reduced-motion: no-preference) {
  .desktop-figure {
    transition: opacity .32s ease, translate .4s cubic-bezier(.2,.75,.25,1);
  }
  .desktop-figure.signal-away { filter: brightness(1.9) drop-shadow(0 0 12px #cba0ff) }
  .desktop-figure.phone-away {
    translate: 0 4%;
    transition: opacity .2s ease-in, translate .2s ease-in;
  }
}
.perch-body {display:block}
.pet-breathe {position:relative}
.sitting .perch-body {
  clip-path:inset(0 0 var(--leg-cut, 28%) 0);
  transform-origin:50% 70%;
  animation:lean-in .62s ease-out both;
}
.sitting :deep(.boots) {
  visibility:var(--boot-visibility, visible);
  animation:tuck .62s both;
}
.sitting :deep(.boots.darkened) {filter:brightness(.42)}
.pet-breathe.sitting {
  translate:0 var(--seat-y);
  scale:var(--seat-scale);
  transform-origin:50% 75%;
  animation:perch-down .62s both,pet-breathe 2.5s .62s ease-in-out infinite;
}
.seat-voice.sitting {
  --seat-y:var(--voice-drop);
  --seat-scale:1;
  translate:0 var(--seat-y);
  animation:perch-down .62s both;
}
/* One clock switches the original legs and the folded legs on the same frame.
   Reversing an already-finished child animation would reuse its elapsed time. */
@keyframes perch-down {
  0%{translate:var(--seat-x) var(--seat-delta);scale:1}
  0%,17%{--leg-cut:0%;--boot-visibility:hidden}
  18%{translate:var(--seat-x) calc(var(--seat-delta) + 3px)}
  18%,100%{--leg-cut:28%;--boot-visibility:visible}
  65%{translate:0 calc(var(--seat-y) + 2px);scale:var(--seat-scale)}
  83%{translate:0 calc(var(--seat-y) - 1px)}
  100%{translate:0 var(--seat-y)}
}
@keyframes lean-in {
  0%,17%{transform:none}
  51%{transform:translateX(-2px) rotate(-2deg) scaleY(.966)}
  80%{transform:rotate(.6deg)}
  100%{transform:none}
}
@keyframes tuck {
  0%,18%{transform:scale(.91,1.26)}
  64%{transform:scale(1,.92)}
  100%{transform:none}
}
.seat-voice.sitting.rising,.pet-breathe.sitting.rising {animation:stand-up .4s both}
.sitting.rising .perch-body {animation:straighten .4s both}
.sitting.rising :deep(.boots) {animation:unfold .4s both}
@keyframes stand-up {
  0%{translate:0 var(--seat-y);scale:var(--seat-scale)}
  22%{translate:0 calc(var(--seat-y) + 2px)}
  0%,82%{--leg-cut:28%;--boot-visibility:visible}
  83%,100%{--leg-cut:0%;--boot-visibility:hidden}
  100%{translate:0 0;scale:1}
}
@keyframes straighten {
  0%,100%{transform:none}
  45%{transform:translateX(-2px) rotate(-2deg) scaleY(.966)}
}
@keyframes unfold {
  0%{transform:none}
  25%{transform:scale(1,.94)}
  82%,100%{transform:scale(.93,1.24)}
}
:global([data-home-dialog][data-perch="ready"]),
:global([data-pet-stop] .card-3d[data-perch]){
  outline:2px solid hsl(var(--primary) / .85);
  box-shadow:0 0 24px hsl(var(--primary) / .35);
}
.seat-hint{
  position:fixed;padding:4px 10px;font-size:13px;font-weight:600;border-radius:12px;
  pointer-events:none;z-index:80;box-shadow:0 2px 8px #18234533;
  background:hsl(var(--primary));color:hsl(var(--primary-foreground));
}
@media(prefers-reduced-motion:reduce){
  .seat-voice,.pet-breathe,.pet-breathe.sitting{transition:none;animation:none!important}
  .sitting .perch-body,.sitting :deep(.boots){animation:none!important}
}
.pet-breathe {
  animation: pet-breathe 2.5s ease-in-out infinite;
  transform-origin: bottom center;
}
@keyframes pet-breathe {
  0%,
  100% {
    transform: scaleY(1);
  }
  50% {
    transform: scaleY(1.03);
  }
}

.click-bounce {
  animation: click-bounce 0.3s ease-out;
}
@keyframes click-bounce {
  0% {
    transform: scale(1);
  }
  40% {
    transform: scale(1.12);
  }
  100% {
    transform: scale(1);
  }
}

.pet-particle {
  animation: pet-particle 0.8s ease-out forwards;
  animation-delay: var(--delay);
  background: #fff !important;
  box-shadow: 0 0 6px 2px rgba(255, 255, 255, 0.7);
}
@keyframes pet-particle {
  0% {
    opacity: 1;
    transform: scale(1.3);
  }
  40% {
    opacity: 0.8;
  }
  100% {
    opacity: 0;
    transform: translate(var(--dx), var(--dy)) scale(0.4);
  }
}

.sleep-z {
  font-family: 'Geist Sans', sans-serif;
  font-weight: 700;
  font-size: 22px;
  color: rgba(0, 0, 0, 0.65);
  text-shadow: 0 0 4px rgba(0, 0, 0, 0.15);
  animation: sleep-z-float 2.5s ease-out forwards;
  animation-delay: var(--delay, 0ms);
  opacity: 0;
}
@keyframes sleep-z-float {
  0% {
    opacity: 0;
    transform: translateY(0) scale(0.6);
  }
  15% {
    opacity: 0.9;
    transform: translateY(-5px) scale(1);
  }
  70% {
    opacity: 0.5;
    transform: translateY(-50px) translateX(8px) scale(1.1);
  }
  100% {
    opacity: 0;
    transform: translateY(-80px) translateX(15px) scale(0.7);
  }
}

.angry-mark {
  top: -12px;
  right: 2px;
  width: 28px;
  height: 28px;
  object-fit: contain;
  animation: angry-pop 0.3s ease-out;
}
@keyframes angry-pop {
  0% {
    transform: scale(0);
    opacity: 0;
  }
  60% {
    transform: scale(1.4);
    opacity: 1;
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}

.singing-note {
  font-size: 18px;
  color: hsl(var(--hue, 50), 80%, 65%);
  text-shadow:
    0 0 10px hsl(var(--hue, 50), 90%, 60%),
    0 0 20px hsl(var(--hue, 50), 80%, 55%);
  animation: note-float 2.5s ease-out forwards;
  animation-delay: var(--delay, 0ms);
  opacity: 0;
}
@keyframes note-float {
  0% {
    opacity: 0;
    transform: translateY(0) scale(0.5) rotate(-10deg);
  }
  20% {
    opacity: 1;
    transform: translateY(-10px) scale(1.2) rotate(5deg);
  }
  60% {
    opacity: 0.7;
    transform: translateY(-45px) translateX(10px) scale(1) rotate(15deg);
  }
  100% {
    opacity: 0;
    transform: translateY(-75px) translateX(20px) scale(0.5) rotate(30deg);
  }
}
</style>
