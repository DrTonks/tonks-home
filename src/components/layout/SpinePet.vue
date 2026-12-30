<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { MessageBox, Microphone, Sunny, Notebook, Setting } from '@element-plus/icons-vue'
import { useMusicStore } from '@/stores/music'
import type { Occasion } from './pet/phone/occasions'
import { useCallInvitations } from './pet/phone/useCallInvitations'
import type { Mode } from './pet/phone/usePhone'
import { dailyVoice, setDailyVoice } from './pet/dailyVoicePreference'
import NichikaVoiceButton from './pet/NichikaVoiceButton.vue'
import { recordingId, useNichikaVoice } from './pet/useNichikaVoice'
import { captionActing } from './pet/nichikaActing'
import { greetings, useReturnGreeting } from './pet/useReturnGreeting'
import { Volume2, VolumeX, Shirt, ArrowLeftRight, MessagesSquare, Video, Pin } from 'lucide-vue-next'
import { useAdminStore } from '@/stores/admin'
import WeatherBubble from './pet/WeatherBubble.vue'
import MemoryNotebook from './pet/MemoryNotebook.vue'
import DevQuestionPanel from './pet/DevQuestionPanel.vue'
import RecommendationManager from './pet/RecommendationManager.vue'
import questionsData from '@/data/pet-questions.json'
import ContextMenu from './ContextMenu.vue'
import QuestionBubble from './pet/QuestionBubble.vue'
import SpeechBubble from './pet/SpeechBubble.vue'
import { useSpeechBubble } from './pet/useSpeechBubble'
import { delivery, restingExpression, speakLine, type FaceChange, type Performance } from './pet/nichikaExpression'
import { reactionPose, useNichikaReactions } from './pet/useNichikaReactions'
import { createRepertoire, dailyScenes, extraMotions, pick, type Pose } from './pet/nichikaLife'
import type { BodyReader } from './welcome/bodyMotion'
import { useSpineSinging } from './pet/useSpineSinging'
import { useNichikaFinish, useNichikaStage, useRepeatAside } from './pet/useNichikaStage'
import { useNichikaNotes } from './pet/useNichikaNotes'
import ClickSparkles from './welcome/ClickSparkles.vue'
import { usePanelSpeaker } from './pet/usePanelSpeaker'
import { useRecordInvitation } from './pet/useRecordInvitation'
import { useIdleNews } from './pet/useIdleNews'
import { balanceItem, petSwitchItems } from './pet/switchItems'
import { usePetEnvStore } from '@/stores/petEnv'
import { usePetQuestions, type PetQuestion } from '@/composables/usePetQuestions'
import { usePetMemory } from '@/composables/usePetMemory'
import { usePetRecommendation } from '@/composables/usePetRecommendation'
import { usePetQuestionResponder } from '@/composables/usePetQuestionResponder'
import { useWeatherVisitor, type WeatherData, type WeatherIcon } from '@/composables/useWeatherVisitor'
import dialogue from '@/data/pet-dialogue-nichika.json'
import type { WelcomeActor, ActorLook } from './welcome/actor'
import { useOutfitClock } from './pet/useOutfitClock'
import { nichikaLayout } from './pet/nichikaSize'

const props = defineProps<{ songGreeting?: string; guest: boolean; guestRight?: boolean; present: boolean }>()
const petEnv = usePetEnvStore()
const emit = defineEmits<{ balances: [] }>()
const admin = useAdminStore()
const notebook = ref(false)
const debug = ref(false)
const inbox = ref(false)
const forecast = ref<WeatherData | null>(null)
const wardrobe = ref(false)
const mirror = shallowRef<HTMLElement>()
const dock = ref<HTMLElement>()
const connectEnabled = import.meta.env.VITE_NICHIKA_CONNECT !== 'false'
const phone = ref<{ mode: Mode; occasion: Occasion }>()
const music = useMusicStore()
const PhoneScreen = defineAsyncComponent({
  loader: () => import('./pet/phone/PhoneScreen.vue'),
  onError(_error, _retry, fail) {
    closePhone()
    say('手机暂时打不开，稍后再试吧。')
    fail()
  },
})
watch(() => !!phone.value || wardrobe.value, (open, _, cleanup) => {
  if (!open) return
  petEnv.petModal = 'nichika'
  cleanup(() => { if (petEnv.petModal === 'nichika') petEnv.petModal = undefined })
}, { flush: 'sync' })
function openPhone(mode: Mode, occasion: Occasion = 'outgoing') {
  if (!connectEnabled || (mode !== 'chat' && !admin.isLoggedIn) || !active.value || phone.value ||
    wardrobe.value || petEnv.dialogActive || petEnv.petModal || petEnv.isQuestionActive || nativeDialogOpen()) return
  menu.value = false
  forecast.value = null
  bubble.hide()
  phone.value = { mode, occasion }
}
// Only a presented phone requests the canvas. Leave the portrait in its
// dock through the fade, including while an incoming call awaits permission.
const phoneStage = shallowRef<HTMLElement>()
watch(phoneStage, async target => {
  if (!target) return
  const fade = dock.value?.getAnimations().find(a =>
    'transitionProperty' in a && a.transitionProperty === 'opacity')
  // A change to reduced motion can cancel the transition mid-flight.
  if (fade) await fade.finished.catch(() => {})
  if (phoneStage.value === target && target.isConnected &&
      target.closest('dialog[open]:not(.closing)')) mirror.value = target
}, { flush: 'post' })

function closePhone() {
  phoneStage.value = undefined
  mirror.value = undefined
  phone.value = undefined
}
function nativeDialogOpen() {
  return !!document.querySelector('dialog[open]')
}
const Wardrobe = defineAsyncComponent({
  loader: () => import('./pet/NichikaWardrobe.vue'),
  onError(_error, _retry, fail) {
    closeWardrobe()
    say('衣橱暂时打不开，等会儿再试试吧。')
    fail()
  },
})
// The portrait ends mid-leg. Drag along the bottom and preserve the relative
// position through resizes, including ones that occur during a dialog.
const root = ref<HTMLElement>()
const crossing = ref(false)
const greeting = ref(false)
// A fresh guest enters from the left unless the duet partner is there.
// Switching tracks never overrides a visitor's drag.
const horizontal = ref(props.guest && !props.guestRight ? 0 : 1)
const viewport = ref({ w: innerWidth, h: innerHeight })
const panelWidth = ref(0)
const panelHeight = ref(0)
const dragging = ref(false)
const pos = computed(() => nichikaLayout(viewport.value.w, viewport.value.h,
  horizontal.value, panelWidth.value, props.guest, dragging.value))
const W = computed(() => pos.value.w)
const H = computed(() => pos.value.h)
const placement = computed(() => horizontal.value >= .5 ? 'left' : 'right')
function resize() {
  viewport.value = { w: innerWidth, h: innerHeight }
}
const canvas = ref<HTMLCanvasElement>()
const canvasVersion = ref(0)
let recoverTimer = 0
let lastRecovery = -Infinity
const actor = shallowRef<WelcomeActor>()
const controller = new AbortController()
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = ref(motion.matches)
const hidden = ref(document.hidden)
const still = ref(false)
const previewReady = ref(false)
const previewFailed = ref(false)
const unavailable = computed(() => previewFailed.value && still.value)
const menu = ref(false)
const point = ref({ x: 0, y: 0 })
const muted = ref(false)
const active = computed(() => props.present && !petEnv.isCollapsing)
const bubble = useSpeechBubble({ expressive: true })
const questions = usePetQuestions(() => false)
const writing = ref(false)
const { currentQuestion: question, isActive: asking } = questions
// Let an open question finish, even if music starts while the visitor types.
const { singing, onAccent, sampleSong, mouth, vowel, phrase, emphasis, audioEl, introRoom } = useSpineSinging(bubble, () =>
  !!phone.value || muted.value || writing.value || !active.value ||
  (props.guest && !music.nichikaSource && !music.duet) ||
  (bubble.visible.value && !bubble.isMusicMode()))
// Overlay only the caption. The live mouth track and LRC keep advancing.
const encore = useNichikaFinish(
  audioEl, () => music.currentStreamUrl, singing, phrase,
  () => !props.guest && active.value && !hidden.value && !petEnv.dialogActive && !wardrobe.value && !menu.value,
  stopped => {
    if (bubble.visible.value || performance.now() - lastComment <= 75000 || Math.random() >= .45) return
    if (stopped) {
      if (chatReady()) sayWithVoice(repertoire.draw(['finish'], true)!, 'n_thanks', 'smile2')
      return
    }
    if (!music.duet && music.currentTime < 2 && introRoom.value && !props.songGreeting) {
      lastComment = performance.now()
      return repertoire.draw(['finish'], true)
    }
  },
)
const songHello = computed(() => {
  if (!active.value || phone.value || asking.value || wardrobe.value || forecast.value || muted.value ||
    (bubble.visible.value && !bubble.isMusicMode())) return ''
  return props.songGreeting || encore.value
})
const memory = usePetMemory()
const weather = useWeatherVisitor()
const weatherCareText = computed(() => weather.pickWeatherCareLine(dialogue.weather_talk, forecast.value))
const responder = usePetQuestionResponder('nichika', dialogue, bubble, getCenter)
const recommendation = usePetRecommendation(() => question.value?.id, () => memory.getValue('user_name'),
  () => weather.getLocationData()?.city || null, respond)
const occupiedOutsideQuestion = () => crossing.value || wardrobe.value || !!forecast.value || unavailable.value ||
  !active.value || hidden.value || singing.value ||
  menu.value || notebook.value || inbox.value || debug.value
const occupiedWithoutDragOrPhone = () => asking.value || occupiedOutsideQuestion()
const occupiedOutsidePhone = () => dragging.value || occupiedWithoutDragOrPhone()
const occupied = () => !!phone.value || occupiedOutsidePhone()
const busy = () => occupied() || !!songHello.value
// Pausing the sing-along should leave the resident free to interact.
const musicBusy = () => music.isPlaying && (!muted.value || !!props.guest)
const reactions = useNichikaReactions(bubble,
  () => busy() || !!props.songGreeting || musicBusy() || petEnv.dialogActive,
  // A line already typing stays with the portrait while it is dragged.
  () => !props.guest && !phone.value && !occupiedWithoutDragOrPhone() && !songHello.value &&
    !musicBusy() && petEnv.dialogPanel?.dataset.petPanel === 'diary')
const { current: outfitId, automatic, pin, restore } = useOutfitClock(actor, () =>
  busy() || petEnv.dialogActive || bubble.visible.value || greeting.value)
usePanelSpeaker({
  pet: 'nichika', bubble, busy: () => busy() || musicBusy(),
  speakDiary: reactions.diary, panel: () => petEnv.dialogPanel, figure: () => canvas.value,
}, () => !props.guest && active.value)
const inviting = useRecordInvitation({
  music, bubble, panel: () => petEnv.dialogPanel,
  busy: () => props.guest || busy() || (!actor.value && !(still.value && previewReady.value)),
})
const aboveHead = computed(() => props.guest || inviting.value || (!!songHello.value && petEnv.dialogActive))
const offerNews = useIdleNews('nichika', bubble, () => busy() || petEnv.dialogActive, reactions.review)
let chatter = 0
let speechEnd = 0
const repertoire = createRepertoire()
const chatterTick = 28000
let nextChat = performance.now() + chatterTick * pick([1, 2])
let lastComment = -Infinity
let changedOutfit = false
let pointer: { id: number; x: number; y: number; left: number } | undefined
const pressed = ref(false)
const pendingAction = ref(false)
const loading = ref(false)

// A guest owns only explicit interactions. A pending gesture, the opening
// of an async dialog and its return animation all count as one interaction.
watch(() => props.guest && (pressed.value || menu.value || crossing.value || pendingAction.value ||
  !!phone.value || wardrobe.value || notebook.value || inbox.value || debug.value || !!forecast.value ||
  (bubble.visible.value && !bubble.isMusicMode())), (engaged, _, cleanup) => {
  if (!props.guest || engaged) {
    petEnv.nichikaInteracting = engaged
  } else if (petEnv.nichikaInteracting) {
    const timer = window.setTimeout(() => { petEnv.nichikaInteracting = false }, 550)
    cleanup(() => clearTimeout(timer))
  }
}, { flush: 'sync' })

watch(() => petEnv.dialogPanel, (panel, _, cleanup) => {
  function measure() {
    panelWidth.value = panel?.offsetWidth ?? 0
    panelHeight.value = panel?.offsetHeight ?? 0
  }
  measure()
  pointer = undefined
  pressed.value = dragging.value = false
  if (!panel) return
  const observer = new ResizeObserver(measure)
  observer.observe(panel)
  cleanup(() => observer.disconnect())
}, { immediate: true, flush: 'post' })

// Match the horizontal slide without resizing the WebGL canvas every frame.
watch([panelWidth, H], ([width, height], [previous, oldHeight], cleanup) => {
  const figure = dock.value?.parentElement
  if (!figure || reduced.value || dragging.value || width === previous || height === oldHeight) return
  const resize = figure.animate(
    [{ transform: 'scale(' + oldHeight / height + ')' }, { transform: 'scale(1)' }],
    { duration: 280, easing: 'ease-out' },
  )
  cleanup(() => resize.cancel())
}, { flush: 'post' })

function getCenter() {
  return { x: pos.value.x + W.value / 2, y: viewport.value.h - H.value / 2 }
}
function ask() {
  if (props.guest || petEnv.isQuestionActive || singing.value || petEnv.dialogActive || wardrobe.value) return
  if (!questions.pickQuestion()) return
  forecast.value = null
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
function say(text: string) {
  if (!active.value || singing.value || asking.value || petEnv.dialogActive) return
  bubble.say(text, true, true)
}
function react(text: string, id: string, act?: Pose | Performance, turns?: FaceChange[]) {
  const expression = typeof act === 'string' ? delivery(id, act) : act
  if (!reactions.reply(text, id, expression, turns)) return false
  lastComment = performance.now()
  return true
}
// Questions are spoken only on demand from their expanded card. They share
// the same player as ordinary bubbles, so submitting or closing cancels audio.
const questionText = () => asking.value ? question.value?.personas.nichika ?? '' : ''
const voice = useNichikaVoice(bubble, () => {
  if (props.guest || music.isPlaying || music.phoneActive || petEnv.petModal) return true
  if (asking.value) return occupiedOutsideQuestion() || dragging.value || !!phone.value || petEnv.dialogActive
  const panel = petEnv.dialogPanel?.dataset.petPanel
  const panelHint = panel && ['calendar', 'memory', 'help'].includes(panel) &&
    ['extra_08', 'extra_09', 'extra_10'].includes(recordingId(bubble.text.value) ?? '')
  return busy() || (petEnv.dialogActive && !panelHint) || writing.value || petEnv.isQuestionActive
}, questionText)

function canStartSpeech() {
  return !nativeDialogOpen() && !document.querySelector('input:focus,textarea:focus,[contenteditable]:focus')
}

// Local answers and diary notices can arrive after a thinking animation.
// Only consider the new caption once. Never replay when a blocker clears.
watch(() => bubble.visible.value && bubble.mode.value === 'typing' && recordingId(bubble.text.value), id => {
  if (id && (id.startsWith('reply_') || ['extra_06', 'extra_07', 'extra_12'].includes(id)) &&
      canStartSpeech()) voice.play()
}, { flush: 'post' })
function sayWithVoice(text: string, id: string, act?: Pose | Performance, turns?: FaceChange[], manual = false) {
  const take = recordingId(text)
  const acting = take && !reduced.value
    ? captionActing(take, text, typeof act === 'string' ? delivery(id, act) : act ?? delivery(id))
    : undefined
  if (!react(text, id, acting?.initial ?? act, acting?.turns ?? turns)) return false
  if (canStartSpeech()) voice.play(manual)
  return true
}
useReturnGreeting(
  () => !props.guest && active.value,
  () => chatReady() && !music.isPlaying && !petEnv.petModal && !pendingAction.value &&
    !petEnv.isQuestionActive && performance.now() - lastComment > 25_000,
  () => !!music.currentSong && music.currentTime > 4 && music.duration - music.currentTime > 5,
  key => sayWithVoice(greetings[key], 'n_wave', key === 'wry' ? 'shy1' : 'smile1'),
)
// A pause requests quiet. Only an explicit click can voice this aside.
useRepeatAside(audioEl, () => music.currentStreamUrl, () => music.isPlaying,
  () => !props.guest && !muted.value && !music.phoneActive && document.hasFocus() &&
    chatReady() && performance.now() - lastComment > 75_000,
  () => react('又听了一遍啊。……我都快会唱了。', 'n_star', 'shy1'),
)
function toggleDaily() {
  menu.value = false
  setDailyVoice(!dailyVoice.value)
  if (dailyVoice.value && !music.isPlaying && chatReady())
    sayWithVoice('啊，是你。今天也来听歌吗？', 'n_wave', 'smile1', undefined, true)
}
const sparkles = ref<InstanceType<typeof ClickSparkles>>()
let lastNod = -Infinity
function poke(event?: PointerEvent) {
  // A tap still gets visual feedback during a song or the dialogue cooldown.
  sparkles.value?.burst(event?.offsetX ?? W.value / 2, event?.offsetY ?? H.value * .35)
  const now = performance.now()
  if (singing.value && !reduced.value && !petEnv.dialogActive && !menu.value && !wardrobe.value && now - lastNod > 2000) {
    actor.value?.glance('yes')
    actor.value?.tilt?.('beat', horizontal.value > .5 ? 1 : -1)
    lastNod = now
  }
  if (!reactions.canReply()) return
  const hit = repertoire.poke(now)
  if (!hit) return
  sayWithVoice(hit.text, hit.sticker, hit.expression, hit.turns)
}
function signal(_x: number, _y: number, double: boolean) {
  return double && sayWithVoice('嗯？在叫我吗？', 'n_curious')
}
defineExpose({ getCenter, signal, provoke: () => sayWithVoice('喂……这个手势我可是看得懂的。', 'n_angry') })

async function showWeather() {
  forecast.value = null
  pendingAction.value = true
  try { await weather.ensureLoaded() } finally { pendingAction.value = false }
  // An explicit weather request can interrupt the song invitation.
  if (occupied() || petEnv.dialogActive || controller.signal.aborted) return
  const data = weather.getWeatherData()
  if (!data) return say('唔，现在看不到天气，等会儿再试吧。')
  bubble.hide()
  forecast.value = data
}
watch([bubble.visible, () => petEnv.dialogActive], ([visible, panel]) => {
  if (visible || panel) forecast.value = null
})

function debugQuestion(id: string) {
  const q = (questionsData as PetQuestion[]).find(item => item.id === id)
  if (!q || !admin.isLoggedIn || props.guest || petEnv.isQuestionActive || singing.value || (q.kind === 'memory' && q.key && memory.hasMemory(q.key))) return
  if (memory.isRejected(id)) memory.unrejectQuestion(id)
  forecast.value = null
  bubble.hide()
  questions.currentQuestion.value = questions.hydrateQuestion(q)
  asking.value = petEnv.isQuestionActive = true
}
function debugMemory() {
  const text = memory.pickMemoryLine(['我记得，你喜欢{{favorite_color}}，对吧？', '{{user_name}}，今天也来啦。'])
  say(text ?? '上次的事情，我都记在笔记里了哦。')
}
function debugWeather(name: string, desc: string, temp: number, tempMin: number, tempMax: number) {
  const icon = name as WeatherIcon
  const code = { sunny: 0, 'partly-cloudy': 4, cloudy: 3, rain: 14, shower: 10, snow: 21, thunder: 11, fog: 30 }[icon]
  bubble.hide()
  forecast.value = { city: '模拟城市', temp, desc, icon, weatherCode: code,
    tomorrow: { icon, tempMin, tempMax, desc, weatherCode: code } }
}

async function openWardrobe() {
  if (loading.value || wardrobe.value || petEnv.dialogActive || petEnv.petModal) return
  if (!actor.value) {
    pendingAction.value = true
    try { await prepare(true) } finally { pendingAction.value = false }
  }
  if (!actor.value || !active.value || controller.signal.aborted || phone.value || petEnv.dialogActive || petEnv.petModal || nativeDialogOpen()) return
  forecast.value = null
  wardrobe.value = true
}

function closeWardrobe() {
  if (!wardrobe.value) return
  mirror.value = undefined
  wardrobe.value = false
}
function applyOutfit(look: ActorLook, id: string) {
  if (!actor.value || !wardrobe.value) throw Error('Wardrobe closed')
  actor.value.change(look)
  outfitId.value = id
  pin(id)
  changedOutfit = true
}

// Dragging stays continuous. The menu shortcut takes the shorter route
// around the edges, without crossing the work area.
let trip: Animation | undefined
let greetEnd = 0
function cancelMovement() {
  trip?.cancel()
  trip = undefined
  crossing.value = false
  clearTimeout(greetEnd)
  greeting.value = false
}
function enter(side: number) {
  const element = root.value
  if (!element || reduced.value || hidden.value || !active.value || !element.animate) return
  const from = side * H.value * .60
  trip = element.animate([
    { translate: from + 'px 3%', easing: 'cubic-bezier(.17,.72,.2,1)' },
    { translate: -side * W.value * .04 + 'px 0', offset: .76, easing: 'ease-in-out' },
    { translate: '0 0' },
  ], { duration: 560 })
  if (!singing.value && !bubble.visible.value && !asking.value && !phone.value) {
    greeting.value = true
    greetEnd = window.setTimeout(() => { greeting.value = false }, 1550)
  }
}
async function changeSide() {
  const element = root.value
  if (!element || crossing.value) return
  cancelMovement()
  const side = horizontal.value >= .5 ? 1 : -1
  const target = side === 1 ? 0 : 1
  if (reduced.value || hidden.value || !element.animate) {
    horizontal.value = target
    return
  }
  crossing.value = true
  const distance = side === 1 ? innerWidth - pos.value.x : pos.value.x + W.value
  const departure = trip = element.animate([
    { translate: '0 0', opacity: 1 },
    { translate: side * (distance + H.value * .2) + 'px 2%', opacity: 0 },
  ], { duration: 290, easing: 'ease-in', fill: 'forwards' })
  try { await departure.finished } catch { return }
  if (trip !== departure) return
  horizontal.value = target
  await nextTick()
  if (trip !== departure) return
  // Commit the new left edge while its normal panel transition is disabled.
  void element.offsetLeft
  departure.cancel()
  enter(-side)
  crossing.value = false
}

const portraitReady = computed(() => !!actor.value || (still.value && previewReady.value))
const notes = useNichikaNotes(() => singing.value && portraitReady.value &&
  !hidden.value && !reduced.value && !wardrobe.value, phrase, mouth)
const showSparkles = computed(() => active.value && portraitReady.value &&
  !hidden.value && !reduced.value && !petEnv.petModal && !petEnv.dialogActive &&
  !crossing.value && !dragging.value && !menu.value && !pendingAction.value)
watch(portraitReady, shown => {
  if (!props.guest && shown && !petEnv.dialogActive && !phone.value && !wardrobe.value && !dragging.value)
    enter(horizontal.value < .5 ? -1 : 1)
}, { once: true, flush: 'post' })
watch([hidden, active, reduced, () => petEnv.dialogActive, phone, wardrobe], () => {
  if (hidden.value || !active.value || reduced.value || petEnv.dialogActive || phone.value || wardrobe.value) cancelMovement()
})

const items = computed(() => [
  ...(props.guest ? [{
    label: '留在桌面', icon: Pin,
    disabled: !petEnv.canSwitch() || petEnv.isQuestionActive,
    action: () => {
      if (petEnv.canSwitch() && !petEnv.isQuestionActive) petEnv.activePetType = 'nichika'
    },
  }] : petSwitchItems(petEnv, false)),
  { label: '打开衣橱', icon: Shirt, action: openWardrobe, disabled: asking.value || loading.value || (!actor.value && !reduced.value && !still.value) },
  { label: horizontal.value >= .5 ? '移到左侧' : '移到右侧', icon: ArrowLeftRight,
    action: changeSide },
  ...(connectEnabled ? [
    { label: '自由聊天', icon: MessagesSquare, action: () => openPhone('chat'), disabled: petEnv.isQuestionActive },
  ] : []),
  ...(connectEnabled && admin.isLoggedIn ? [
    { label: '视频电话', icon: Video, action: () => openPhone('dial'), disabled: petEnv.isQuestionActive },
  ] : []),
  ...(!props.guest ? [{
    label: dailyVoice.value ? '关闭日常语音' : '开启日常 AI 语音',
    icon: dailyVoice.value ? VolumeX : Volume2, action: toggleDaily,
  }] : []),
  { label: muted.value ? '跟唱音乐' : '暂停跟唱', icon: Microphone, action: () => { muted.value = !muted.value } },
  { label: '今日天气', icon: Sunny, action: showWeather, disabled: singing.value || asking.value },
  { label: '查看记忆', icon: Notebook, action: () => { notebook.value = true }, disabled: asking.value },
  ...(!props.guest && admin.isLoggedIn ? [
    balanceItem(() => emit('balances')),
    { label: '推荐收件箱', icon: MessageBox, action: () => { inbox.value = true } },
    { label: '调试提问', icon: Setting, action: () => { debug.value = true } },
  ] : []),
])
function context(e: MouseEvent) {
  if (!active.value || petEnv.dialogActive || petEnv.petModal || crossing.value || nativeDialogOpen()) return
  point.value = { x: e.clientX, y: e.clientY }
  menu.value = true
}
function down(e: PointerEvent) {
  if (!active.value || crossing.value || e.button !== 0 || !e.isPrimary) return
  if (petEnv.dialogActive) e.preventDefault() // leave keyboard focus inside the dialog
  if (trip?.playState === 'running') trip.finish()
  pressed.value = true
  const element = e.currentTarget as HTMLElement
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, left: element.getBoundingClientRect().left }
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
  const click = e.type === 'pointerup' && e.button === 0 && !dragging.value && !petEnv.dialogActive
  pressed.value = dragging.value = false
  pointer = undefined
  if (click) poke(e)
}

// Never try to rebuild a lost WebGL context on a permanently dead canvas.
function recover(event: Event) {
  event.preventDefault()
  if (controller.signal.aborted || event.target !== canvas.value) return
  useStill()
  canvasVersion.value++
  const now = performance.now()
  if (now - lastRecovery < 30000) return
  lastRecovery = now
  recoverTimer = window.setTimeout(() => { if (active.value) void prepare() }, 650)
}
function useStill() {
  closeWardrobe()
  still.value = true
  actor.value?.dispose()
  actor.value = undefined
}
async function prepare(explicit = false) {
  if (!explicit && (reduced.value || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)) {
    still.value = true
    return
  }
  if (loading.value || actor.value || controller.signal.aborted) return
  loading.value = true
  const timeout = window.setTimeout(() => { still.value = true }, 800)
  try {
    const { loadWelcomeActor } = await import('./welcome/actor.js')
    if (!canvas.value || controller.signal.aborted) return
    const signal = controller.signal
    const previous = await restore(signal)
    signal.throwIfAborted()
    const current = canvas.value
    const loaded = await loadWelcomeActor(current, signal, undefined, previous, extraMotions)
    if (signal.aborted || current !== canvas.value) return loaded.dispose()
    actor.value = loaded
    still.value = false
  } catch {
    if (!controller.signal.aborted) {
      useStill()
      if (explicit) say('没有加载到动态立绘，暂时没法换装。')
    }
  } finally {
    clearTimeout(timeout)
    loading.value = false
  }
}

let sway = 1
const stage = useNichikaStage(
  () => singing.value && !hidden.value && !reduced.value ? music.currentSong?.filename : undefined,
  phrase, emphasis,
  () => {
    if (!dragging.value && !wardrobe.value && performance.now() - lastNod > 2000) {
      actor.value?.glance(pick(['eye_left', 'eye_right', 'yes'] as const))
      sway *= -1
      actor.value?.tilt?.('beat', sway)
      lastNod = performance.now()
    }
  },
)

function idleReady() {
  return !props.guest && !busy() && !petEnv.dialogActive && !bubble.visible.value &&
    !greeting.value && !musicBusy() && !pressed.value && portraitReady.value
}
function chatReady() {
  return idleReady() && !document.querySelector('dialog[open],input:focus,textarea:focus,[contenteditable]:focus')
}
// Only watch a nearby, stationary mouse while idle. No frame polling or layout reads.
let lastLook = -Infinity
watch(() => idleReady() && !reduced.value && actor.value, (model, _, cleanup) => {
  if (!model) return
  let timer = 0
  function move(e: PointerEvent) {
    clearTimeout(timer)
    if (e.pointerType !== 'mouse' || e.buttons || performance.now() - lastLook < 24000) return
    const center = getCenter()
    const dx = e.clientX - center.x
    if (Math.abs(dx) < W.value * .15 || Math.abs(dx) > W.value * 1.45 ||
        Math.abs(e.clientY - center.y) > H.value * .55) return
    timer = window.setTimeout(() => {
      if (!chatReady() || !model || model !== actor.value) return
      lastLook = performance.now()
      model.glance(dx < 0 ? 'eye_left' : 'eye_right')
      model.tilt?.('curious', dx < 0 ? 1 : -1)
    }, 1550)
  }
  function cancel() { clearTimeout(timer) }
  window.addEventListener('pointermove', move, { passive: true })
  window.addEventListener('pointerdown', cancel)
  window.addEventListener('blur', cancel)
  document.addEventListener('mouseleave', cancel)
  cleanup(() => {
    cancel()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerdown', cancel)
    window.removeEventListener('blur', cancel)
    document.removeEventListener('mouseleave', cancel)
    model.tilt?.()
  })
}, { immediate: true })

// Guest entrance: acknowledge the other pet without interrupting the song.
watch([actor, active, () => props.guest], ([model, shown, guest], _, cleanup) => {
  if (!model || !shown || !guest) return
  const timer = window.setTimeout(() => {
    if (!hidden.value && !reduced.value && !phone.value && !wardrobe.value && !dragging.value)
      model.glance(horizontal.value < .5 ? 'eye_right' : 'eye_left')
  }, 1250)
  cleanup(() => clearTimeout(timer))
})
watch(wardrobe, open => {
  if (open || !changedOutfit) return
  changedOutfit = false
  if (chatReady() && performance.now() - lastComment > 30000)
    sayWithVoice(repertoire.draw(['outfit'], true)!, 'n_star', 'shy1')
})

// Keep the original deadline across short interruptions. A long interruption
// gets a little breathing room instead of a backlog of gestures.
let nextGesture = 0
let previous: Pose = 'wait'
watch(() => idleReady() && !reduced.value && actor.value, (model, _, cleanup) => {
  if (!model) return
  let timer = 0
  function schedule() {
    const now = performance.now()
    if (!nextGesture) nextGesture = now + 5000 + Math.random() * 7000
    timer = window.setTimeout(() => {
      if (!model || model !== actor.value) return
      nextGesture = 0
      if (!chatReady() || performance.now() - lastLook < 2500) return schedule()
      if (Math.random() < .4) {
        const gaze = pick(['eye_left', 'eye_right', 'yes'] as const)
        model.glance(gaze)
        if (gaze !== 'yes') model.tilt?.('curious', gaze === 'eye_left' ? 1 : -1)
      } else {
        const poses: Pose[] = ['wait1', 'wait2', 'wait3', 'wait4', 'wait']
        previous = pick(poses.filter(p => p !== previous))
        model.pose(previous, 'wait')
      }
      schedule()
    }, Math.max(1800, nextGesture - now))
  }
  schedule()
  cleanup(() => clearTimeout(timer))
}, { immediate: true })

watch([actor, singing, phone, stage, asking, bubble.mode, bubble.visible, bubble.text,
  () => !bubble.visible.value && greeting.value, songHello, bubble.revision],
  ([model, vocal, call], [previous, wasVocal, wasCalling, oldStage], cleanup) => {
    if (vocal && wasVocal && previous === model && !call && !wasCalling && oldStage === stage.value) return
    clearTimeout(speechEnd)
    if (!model || call) return
    if (singing.value) model.setVocalTrack(() => {
      if (onAccent() && !dragging.value && !wardrobe.value && !reduced.value && performance.now() - lastNod > 2000) {
        sway *= -1
        model.tilt?.('beat', sway)
        lastNod = performance.now()
      }
      return mouth()
    }, 'song', vowel)
    else model.setVocalTrack(voice.mouth)
    const speaking = bubble.visible.value && bubble.mode.value === 'typing'
    if (singing.value) model.pose(stage.value, 'smile')
    else if (asking.value) {
      model.pose('think1', 'wait')
      if (!reduced.value) cleanup(watch(voice.beat, beat => {
        model.expression(beat?.lip ?? 'wait', beat?.face ?? 'wait')
      }, { immediate: true }))
    } else if (bubble.visible.value && bubble.mode.value === 'thinking') {
      // The 600 ms typing prelude is too short to raise and lower a hand.
      model.expression('wait', 'serious')
    } else if (bubble.visible.value && bubble.mode.value === 'status') model.pose('think1', 'wait')
    else if (songHello.value) {
      model.pose('smile1', 'smile')
      model.speaking(true)
      speechEnd = window.setTimeout(() => model.speaking(false), 1650)
    } else if (speaking) {
      const expression = reactions.expression() ?? delivery(bubble.reactionId.value)
      cleanup(speakLine(model, bubble.cursor, expression, reactions.turns(), reduced.value ? undefined : voice.beat))
      if (!reduced.value) {
        const [pose, lip, face] = expression
        if (pose === 'think1' || pose === 'think2' || face === 'surp')
          model.tilt?.('curious', 1)
        else if (lip === 'shy' || lip === 'smile')
          model.tilt?.('warm', pose === 'anger1' || pose === 'smile2' ? -1 : 1)
      }
    } else if (bubble.visible.value && bubble.mode.value === 'emoji')
      model.pose(...restingExpression(reactions.expression() ?? reactionPose(bubble.emoji.value)))
    else if (greeting.value) model.pose('smile1', 'smile')
    else model.pose('wait', 'wait')
})
// The resident owns the optional torso pass. Guests, dialogs and the phone
// keep their original animation. Never move the DOM element or its hitbox.
const editing = ref(false)
function checkEditor() {
  // A seek leaves focus on the range for keyboard control. The audio clock
  // already suspends singing motion while the player is seeking.
  const element = document.activeElement
  editing.value = element instanceof HTMLElement &&
    (element.isContentEditable || element.matches('textarea, input:not([type="range"])'))
}
const residentMotion: BodyReader = out => {
  if (trip?.playState === 'running') return
  if (singing.value) sampleSong(out)
  else {
    voice.sampleSpeech(out)
    if (horizontal.value > .5) out.side *= -1
  }
}
const bodyReader = computed(() => {
  if (props.guest || !active.value || hidden.value || reduced.value || still.value ||
      phone.value || wardrobe.value || menu.value || dragging.value || crossing.value ||
      editing.value || writing.value || asking.value || pressed.value || pendingAction.value ||
      petEnv.petModal || petEnv.dialogActive || music.phoneActive || loading.value ||
      notebook.value || inbox.value || debug.value || forecast.value) return
  return singing.value || voice.playing.value ? residentMotion : undefined
})
watch([actor, bodyReader], ([model, read], [previous]) => {
  if (previous && previous !== model) previous.setBodyMotion?.()
  model?.setBodyMotion?.(read)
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
  if (!actor.value && !reduced.value) void prepare()
}
function visibility() { hidden.value = document.hidden }

function retireActor() {
  const model = actor.value
  if (!model) return
  actor.value = undefined
  const root = canvas.value?.closest<HTMLElement>('.nichika-pet')
  if (!root || !props.present || petEnv.activePetType === 'nichika' || reduced.value || hidden.value) return model.dispose()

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

const invitations = useCallInvitations({
  enabled: () => connectEnabled && !props.guest && active.value,
  phone,
  busy: () => occupiedOutsidePhone() || !!songHello.value || petEnv.dialogActive || petEnv.isQuestionActive ||
    petEnv.petModal === 'priestess' || bubble.visible.value || pressed.value || pendingAction.value,
  birthday: memory.isBirthdayToday,
  open: occasion => openPhone('incoming', occasion),
  close: closePhone,
})
watch(active, enabled => { if (!enabled && phone.value) closePhone() })
// A promotion/demotion reuses this instance. Hidden administrator panels
// must not keep the guest alive after their controls disappear.
function closeAdminPanels() {
  debug.value = false
  inbox.value = false
}
watch(() => props.guest, guest => {
  if (!guest) return
  closeAdminPanels()
  if (asking.value) closeQuestion()
})
watch(() => admin.secret, () => {
  closeAdminPanels()
  if (phone.value) closePhone()
})
onMounted(() => {
  checkEditor()
  document.addEventListener('focusin', checkEditor, { signal: controller.signal })
  document.addEventListener('focusout', checkEditor, { signal: controller.signal })
  void prepare()
  if (!props.guest) void weather.ensureLoaded()
  window.addEventListener('resize', resize)
  motion.addEventListener('change', preference)
  document.addEventListener('visibilitychange', visibility)
  chatter = window.setInterval(async () => {
    if (props.guest || busy() || petEnv.dialogActive || bubble.visible.value || await offerNews()) return
    if (controller.signal.aborted || props.guest || busy() || petEnv.dialogActive || bubble.visible.value) return
    if (questions.canAskNow() && Math.random() < .32) ask()
    else if (chatReady()) {
      const now = performance.now()
      if (now < nextChat || now - lastComment < 75000) return reactions.idle()
      nextChat = now + 90000 + Math.random() * 70000
      const text = repertoire.draw(dailyScenes(new Date()))
      if (text) sayWithVoice(text, 'n_idea', pick(['think2', 'smile2', 'wait3', 'shy1'] as const))
    }
  }, chatterTick)
})
onBeforeUnmount(() => {
  cancelMovement()
  controller.abort()
  clearTimeout(recoverTimer)
  clearInterval(chatter)
  clearTimeout(speechEnd)
  closeQuestion()
  bubble.hide()
  window.removeEventListener('resize', resize)
  motion.removeEventListener('change', preference)
  document.removeEventListener('visibilitychange', visibility)
  petEnv.nichikaInteracting = false
  retireActor()
})
</script>

<template>
  <div ref="root" class="fixed nichika-pet select-none" :inert="!present" :data-singing="singing"
    :class="{ 'pet-collapsing': petEnv.isCollapsing, 'song-guest': guest, dragging, crossing, inviting: aboveHead,
      'panel-edge': panelWidth > 0 && !dragging && W > (viewport.w - panelWidth) / 2, 'panel-right': panelWidth > 0 && horizontal >= .5 }"
    :style="{ left: pos.x+'px', bottom: '0px', width: W+'px', height: H+'px', '--figure-h': H+'px', '--pet-y': pos.y+'px', '--pet-x': pos.x+'px',
      '--panel': panelWidth+'px', '--panel-height': panelHeight+'px', '--guest-exit': (horizontal < .5 ? -pos.x - W * 1.5 : viewport.w - pos.x + W * .5) + 'px' }">
    <button v-if="unavailable && !guest" type="button" class="recover rounded-lg border bg-popover px-3 py-2 text-sm"
      @click="petEnv.activePetType = 'static'">日花加载失败，切回普瑞赛斯</button>
    <button v-show="!unavailable" type="button" class="figure" aria-label="七草日花" aria-haspopup="menu"
      :class="{ 'cursor-grab': !dragging, 'cursor-grabbing': dragging }"
      :style="{ '--hit': active && !crossing ? 'auto' : 'none' }"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up"
      @click.stop="!$event.detail && poke()" @contextmenu.prevent="context" @dragstart.prevent>
      <div ref="dock" class="dock" :class="{ 'phone-away': !!phoneStage }">
        <Teleport :to="mirror ?? 'body'" :disabled="!mirror">
          <div class="portrait">
            <img v-if="still" src="/assets/welcome/preview.png" alt="" @load="previewReady = true" @error="previewFailed = true" />
            <canvas :key="canvasVersion" ref="canvas" :class="{ drawn: !!actor && !still }" @webglcontextlost="recover"></canvas>
          </div>
        </Teleport>
      </div>
      <span v-for="n in notes" :key="n.id" class="singing-note" aria-hidden="true"
        :style="{ left: n.x + '%', top: n.y + '%', '--hue': n.hue,
          '--side': n.x < 50 ? -1 : 1, animationDelay: n.delay + 'ms' }">{{ n.symbol }}</span>
      <ClickSparkles v-if="showSparkles" ref="sparkles" />
    </button>
    <SpeechBubble :visible="!!songHello || bubble.visible.value" :mode="songHello ? 'typing' : bubble.mode.value"
      :writer="songHello ? undefined : bubble" :text="songHello || bubble.text.value"
      :original="bubble.original.value" :translation="bubble.translation.value" :emoji="bubble.emoji.value"
      :emoji-label="bubble.emojiLabel.value" :placement="placement"
      :vertical-offset="H * .12" :horizontal-offset="aboveHead ? W - 6 : W * .1">
      <template #voice>
        <NichikaVoiceButton :voice="voice" />
      </template>
    </SpeechBubble>
    <QuestionBubble :visible="asking && !!question" :question-text="question?.personas.nichika ?? ''"
      :input-type="question?.inputType" :choices="question?.choices ?? []" :placeholder="question?.placeholder"
      :icon-name="question?.icon" :max-length="question?.maxLength" :permanent-reject="question?.allowPermanentReject"
      :recommendation-category="recommendation.category.value" :recommendation-state="recommendation.state.value"
      placement="top"
      @activity="writing = true" @submit="respond" @recommend="recommendation.recommend"
      @answer-input="voice.stop" @reject="closeQuestion('reject')" @close="closeQuestion('ignore')">
      <template #voice><NichikaVoiceButton :voice="voice" /></template>
    </QuestionBubble>
    <WeatherBubble :visible="!!forecast" :weather-data="forecast" :care-text="weatherCareText" :placement="placement"
      :vertical-offset="-H * .38" @close="forecast = null" />
    <MemoryNotebook :visible="notebook" @close="notebook = false" />
    <template v-if="!guest && admin.isLoggedIn">
      <RecommendationManager :visible="inbox" @close="inbox = false" />
      <Teleport to="body">
        <DevQuestionPanel :visible="debug" persona="nichika"
          :has-memories="memory.getFilledKeys().length > 0" :question-is-active="asking"
          @trigger-question="debugQuestion" @trigger-memory="debugMemory" @trigger-weather="debugWeather"
          @close="debug = false" />
      </Teleport>
    </template>
    <Teleport to="body">
      <PhoneScreen v-if="phone" :actor="actor" v-bind="phone" @mirror="phoneStage = $event"
        @close="closePhone" :can-present="invitations.canPresent" @offered="invitations.offered" />
      <Wardrobe v-if="wardrobe" :dock="dock" :current="outfitId" :apply="applyOutfit" :automatic="automatic" @pin="pin"
        @mirror="mirror = $event" @close="closeWardrobe" />
    </Teleport>
    <ContextMenu :show="menu" v-bind="point" :items="items" @close="menu = false" />
  </div>
</template>

<style scoped>
.nichika-pet :deep(.pet-bubble:has(.line-voice)) {
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: min(272px, 48vw);
}
.nichika-pet :deep(.pet-bubble:has(.line-voice) .bubble-text) {
  text-wrap: balance;
}
.nichika-pet :deep(.place-right:has(.line-voice)) { flex-direction: row-reverse; }
.nichika-pet :deep(.place-right .line-voice) { margin: -3px 4px -3px -4px; }

.nichika-pet { pointer-events: none !important; transform-origin: center bottom; }
/* The parent owns opacity and scale during switches and home collapse. */
.nichika-pet:not(.dragging, .crossing, .pet-fade-enter-active, .pet-fade-leave-active, .guest-enter-active, .guest-leave-active, .pet-collapsing) {
  transition: left .28s ease-out;
}
.nichika-pet.pet-fade-enter-from { transform: none; }
/* Keep the fallback beside the gesture toggle, even after a horizontal drag. */
.recover {
  position: absolute;
  left: calc(100vw - var(--pet-x) - 4.5rem);
  bottom: 2.5rem;
  translate: -100% 0;
  width: max-content;
  pointer-events: auto;
}
.nichika-pet.inviting :deep(.pet-bubble) {
  top: auto !important;
  bottom: min(calc(var(--figure-h) + 6px), 100dvh - 112px);
  width: clamp(150px, calc(var(--figure-h) * .37), 220px);
  max-width: clamp(116px, calc(50vw - 485px), 220px);
  --bubble-origin: bottom center;
}
.nichika-pet.inviting :deep(.tail) {
  inset: 100% auto auto 50%;
  border: 0;
  border-bottom: 1px solid hsl(var(--border));
  border-right: 1px solid hsl(var(--border));
}
.nichika-pet.song-guest :deep(.pet-bubble) {
  --caption-width: clamp(120px, (100vw - var(--panel)) / 2 - 16px, 220px);
  inset: auto auto calc(100% + 4px) clamp(calc(var(--caption-width) / 2 + 8px - var(--pet-x)), 50%, calc(100vw - var(--pet-x) - var(--caption-width) / 2 - 8px)) !important;
  translate: -50% 0;
  width: max-content;
  max-width: var(--caption-width);
  overflow-wrap: anywhere;
}
.song-guest :deep(.lyric-main), .song-guest :deep(.lyric-sub) {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
@media (max-height: 360px) {
  .song-guest :deep(.lyric-main), .song-guest :deep(.lyric-sub) { -webkit-line-clamp: 2; }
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
  transform-origin: left bottom;
  pointer-events: none;
}
/* Limit pointer capture without cutting off long hair, sleeves or skirts. */
.figure::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: var(--hit);
  /* Leave room for the hand toggle in the lower-right corner, even at 310px high. */
  --knee: min(90%, 100% - 66px);
  --inner: min(72%, 100% - 66px);
  clip-path: polygon(12% 0, 88% 0, 88% 23%, 100% 45%, 100% min(78%, 100% - 75px),
    var(--inner) var(--knee), var(--inner) 100%, 28% 100%, 28% var(--knee), 0 78%, 0 45%, 12% 23%);
}
/* On nearly full-width dialogs leave the visible head and shoulders draggable
   even with no side gutter. Keep the lower form controls click-through. */
.panel-edge .figure::before {
  --edge: clamp(0px, (100vw - var(--panel)) / 2, 100%);
  --bottom: max(52%, 100% - (100dvh - var(--panel-height)) / 2);
  clip-path: polygon(0 0, 86% 0, 86% 52%, var(--edge) 52%, var(--edge) var(--bottom),
    100% var(--bottom), 100% 100%, 0 100%);
}
.panel-edge.panel-right .figure::before { transform: scaleX(-1); }
.dock, .portrait {
  position: absolute; top: 0; left: 50%; translate: -50% 0; aspect-ratio: .68; height: 100%; pointer-events: none;
}
.portrait canvas, .portrait img {
  position: absolute; inset: 0; width: 100%; max-width: none; height: 100%; object-fit: contain;
  pointer-events: none; opacity: 0; transition: opacity .25s;
}
.figure .dock { height: 104%; }
.singing-note {
  position: absolute;
  pointer-events: none;
  translate: -50% -50%;
  font: 600 clamp(16px, calc(var(--figure-h) * .036), 24px)/1 sans-serif;
  color: hsl(var(--hue) 76% 41%);
  text-shadow: 0 0 3px white, 0 0 10px hsl(var(--hue) 85% 60% / .55);
  opacity: 0;
  animation: note-float 2.5s ease-out forwards;
}
.dark .singing-note {
  color: hsl(var(--hue) 90% 73%);
  text-shadow: 0 0 3px #211d32, 0 0 12px hsl(var(--hue) 90% 62% / .8);
}
@keyframes note-float {
  from { transform: scale(.5) rotate(-12deg); }
  20% { opacity: 1; transform: translateY(calc(var(--figure-h) * -.025)) scale(1.15); }
  60% { opacity: .8; transform: translate(calc(var(--side) * .45em), calc(var(--figure-h) * -.11)) rotate(12deg); }
  to { opacity: 0; transform: translate(calc(var(--side) * .75em), calc(var(--figure-h) * -.2)) scale(.65) rotate(25deg); }
}
@media (prefers-reduced-motion: no-preference) {
  /* The same dock fades out before handoff and back in after the return. */
  .dock { transition: opacity .32s ease, transform .4s cubic-bezier(.2,.75,.25,1); }
  .dock.phone-away {
    opacity: 0;
    transform: translateY(4%);
    transition: opacity .2s ease-in, transform .2s ease-in;
  }
}
.portrait { transform-origin: 50% 0; }
.portrait .drawn, .portrait img { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .nichika-pet:not(.dragging), .portrait canvas { transition: none; }
}
</style>
