<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useDocumentVisibility, useEventListener } from '@vueuse/core'
import { usePetEnvStore } from '@/stores/petEnv'
import { usePetReactions } from '@/composables/usePetReactions'
import { useWeatherVisitor, type WeatherData } from '@/composables/useWeatherVisitor'
import dialogue from '@/data/pet-dialogue.json'
import { petSwitchItems } from './switchItems'
import { useCameoMusic } from './useCameoMusic'
import ContextMenu, { type ContextMenuItem } from '../ContextMenu.vue'
import WeatherBubble from './WeatherBubble.vue'
import MemoryNotebook from './MemoryNotebook.vue'
import type { Pose, CameoScene } from './phone/usePhone'
import { MessagesSquare, Minimize2, Music2, CloudSun, BookOpen, Sparkles, Clock3 } from 'lucide-vue-next'
import { cameoLines, meetingStage } from './cameoLines'
import { createVisitDuration } from './priestessCameo'
import SpeechBubble from './SpeechBubble.vue'
import { useSpeechBubble, type SpeechBubbleApi } from './useSpeechBubble'
import PriestessPortrait from './PriestessPortrait.vue'

const props = defineProps<{ shown: boolean; left: boolean; lyrics: SpeechBubbleApi; encounter: number }>()
const emit = defineEmits<{ ready: []; close: [] }>()
const CameoChat = defineAsyncComponent({
  loader: () => import('./CameoChat.vue'),
  errorComponent: () => null,
  onError(_error, _retry, fail) {
    if (props.shown && chatting.value) {
      toggleChat()
      say('聊天暂时打不开。……我还在这里。', 'sad1')
    }
    fail()
  },
})
const chatting = ref(false)
const chatFace = ref<Pose>('wait')
const speaking = ref(false)
let interaction: CameoScene['interaction'] = 'none'
const visibility = useDocumentVisibility()
const bubble = useSpeechBubble({ expressive: true })
const farewell = ref(false)
const visit = createVisitDuration()
const lines = cameoLines(props.encounter)
let nextIdle = 50 + Math.floor(Math.random() * 20)
let asides = 0
const level = computed(() => bubble.visible.value && bubble.mode.value === 'typing' &&
  bubble.cursor.value.talking ? (bubble.cursor.value.end % 2 ? .48 : .16) : 0)

const env = usePetEnvStore()
const weather = useWeatherVisitor()
const forecast = ref<WeatherData | null>(null)
const care = computed(() => weather.pickWeatherCareLine(dialogue.weather_talk, forecast.value))
const notebook = ref(false)
const menu = ref<{x: number; y: number}>()
const blocked = computed(() => env.dialogActive || notebook.value || env.nichikaInteracting)
const { music, singing, vocal, sing } = useCameoMusic(props.lyrics, () => props.shown)
const reactions = usePetReactions('static', bubble)
const expression = ref<Pose>('wait')
const speaker = computed(() => bubble.visible.value || !singing.value ? bubble : props.lyrics)
const face = computed<Pose>(() => {
  if (chatting.value) return chatFace.value
  if (bubble.visible.value) {
    if (bubble.mode.value === 'thinking') return 'think1'
    if (bubble.cursor.value.done && expression.value === 'surp1') return 'smile2'
    if (bubble.cursor.value.done && expression.value === 'think2') return 'smile1'
    return expression.value
  }
  if (singing.value) return props.lyrics.mode.value === 'lyric' ? 'smile2' : 'think1'
  return 'wait'
})
let weatherRequest = 0
function scene(): CameoScene {
  const code = weather.getFreshWeatherData()?.weatherCode
  return {
    stage: meetingStage(props.encounter),
    duration: visit.elapsed < 60 ? 0 : visit.elapsed < 120 ? 1 : 2,
    interaction,
    music: singing.value ? 'singing' : music.isPlaying ? 'listening' : 'quiet',
    weather: code != null && Number.isInteger(code) && code >= 0 && code <= 38 ? code : 99,
  }
}
function toggleChat() {
  interact()
  menu.value = undefined
  chatFace.value = 'wait'
  speaking.value = false
  bubble.hide()
  chatting.value = !chatting.value
}
function chatMouth() {
  return speaking.value ? .4 * Math.abs(Math.sin(performance.now() / 98)) : 0
}
function chatPose(pose: Pose, talking: boolean) {
  chatFace.value = pose
  speaking.value = talking
}
function interact() {
  weatherRequest++
  forecast.value = null
  visit.extend()
  nextIdle = visit.elapsed + 55
  farewell.value = false
}
function say(text: string, pose: Pose) {
  expression.value = pose
  bubble.say(text, true, true)
}
async function reportWeather() {
  interaction = 'weather'
  interact()
  const request = weatherRequest
  if (!weather.getWeatherData()) {
    say('让我看看……', 'think1')
    await weather.ensureLoaded()
  }
  if (!props.shown || request !== weatherRequest || blocked.value) return
  bubble.hide()
  forecast.value = weather.getWeatherData()
  if (!forecast.value) say('暂时收不到天气信息。稍后再试试吧。', 'sad1')
}
let lastPoke = -Infinity
let count = 0
function poke(event: MouseEvent) {
  if (blocked.value || !props.shown || chatting.value) return
  const now = performance.now()
  if (now - lastPoke < 250) return
  count = now - lastPoke < 2400 ? count + 1 : 1
  lastPoke = now
  const staying = farewell.value
  interaction = staying ? 'stay' : 'poke'
  interact()
  if (staying) return say('……好吧。再陪你一会儿。', 'smile1')
  if (count >= 3) {
    expression.value = 'anger1'
    return reactions.sayLocal('angry', '你是在测试我的耐心吗？', true)
  }
  if (count === 2) return say('我在。……一直都在。', 'think2')
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const x = (event.clientX - bounds.left) / bounds.width
  const y = (event.clientY - bounds.top) / bounds.height
  if (!event.detail) return say('我在听。', 'smile1')
  if (y < .16) {
    interaction = 'head'
    return say('好了。再摸下去，头发要乱了。', 'shy1')
  }
  if (y < .31) {
    interaction = 'face'
    return say('……想看清我的眼睛？', 'surp1')
  }
  // The badge hangs on the left side of the portrait, above the suitcase.
  if (x > .285 && x < .405 && y > .425 && y < .545) {
    interaction = 'badge'
    return say(...lines.badge)
  }
  if (y > .72) {
    interaction = 'case'
    return say(...lines.suitcase())
  }
  expression.value = 'touch'
  reactions.sayLocal('happy', '嗯？你叫我？', true)
}
function openMenu(event: MouseEvent) {
  if (blocked.value || !props.shown) return
  bubble.cancelPendingReaction()
  menu.value = { x: event.clientX, y: event.clientY }
}
const items = computed<ContextMenuItem[]>(() => chatting.value ? [
  { label: '结束聊天', icon: MessagesSquare, action: toggleChat },
] : [
  ...(import.meta.env.VITE_NICHIKA_CONNECT !== 'false'
    ? [{ label: '自由聊天', icon: MessagesSquare, action: toggleChat }] : []),
  { label: singing.value ? '暂停演唱' : '唱首歌吧', icon: Music2, action: () => {
    interact()
    bubble.hide()
    if (singing.value) music.togglePlay()
    else if (!sing()) say('换一首有歌词的歌给我吧。', 'smile1')
  } },
  { label: '今日天气', icon: CloudSun, action: reportWeather },
  { label: '查看记忆', icon: BookOpen, action: () => { interact(); notebook.value = true } },
  { label: '关于现在的你', icon: Sparkles, action: () => {
    interact()
    interaction = 'about'
    say(...lines.about)
  } },
  { label: '再陪我一会儿', icon: Clock3, action: () => {
    interact()
    interaction = 'stay'
    visit.extend(visit.remaining + 120)
    say('那就再留一会儿。你慢慢来。', 'smile1')
  } },
  { label: '变回去吧', icon: Minimize2, action: () => emit('close') },
  ...petSwitchItems(env, music.isPlaying),
])
watch(blocked, busy => {
  if (busy) {
    weatherRequest++
    menu.value = undefined
    forecast.value = null
    bubble.hide()
  }
})
watch(singing, on => {
  if (on) {
    interact()
    bubble.hide()
  }
})

function aside(index: number) {
  if (music.isPlaying && music.currentSong) {
    if (index === 0) say('这首歌……让我再听一会儿吧。', 'smile1')
    return
  }
  if (index === 0) {
    const hour = new Date().getHours()
    if (hour < 5) return say('还醒着？陪你把这一页看完，就休息吧。', 'sad1')
    if (hour < 9) return say('早。今天第一件想做的事，想好了吗？', 'smile1')
    const current = weather.getFreshWeatherData()
    if (current) return say(weather.pickWeatherCareLine(dialogue.weather_talk, current), 'think1')
  }
  say(...lines.idle())
}

useEventListener('keydown', e => {
  if (!props.shown || e.key !== 'Escape' || e.isComposing || menu.value) return
  if (notebook.value && !(e.target instanceof Element && e.target.closest('.notebook-card'))) {
    notebook.value = false
    return
  }
  if (blocked.value) return
  if (chatting.value) toggleChat()
  else if (forecast.value) forecast.value = null
  else emit('close')
}, { capture: true })
watch(() => props.shown, (active, _, cleanup) => {
  if (!active) {
    chatting.value = false
    return
  }
  expression.value = lines.arrival[1]
  bubble.say(lines.arrival[0], true)
  const timer = setInterval(() => {
    if (visibility.value !== 'visible' || blocked.value) return
    const paused = !!menu.value || !!forecast.value || chatting.value || singing.value
    visit.tick(paused)
    if (paused) return
    if (!farewell.value && visit.remaining <= 12 && !bubble.visible.value) {
      farewell.value = true
      say(...lines.farewell())
    } else if (farewell.value && !visit.remaining && !bubble.visible.value) emit('close')
    else if (!farewell.value && !bubble.visible.value && visit.remaining > 25 && visit.elapsed >= nextIdle && asides < 3) {
      nextIdle = visit.elapsed + 65 + Math.floor(Math.random() * 20)
      aside(asides++)
    }
  }, 1000)
  cleanup(() => { weatherRequest++; clearInterval(timer); bubble.hide() })
})
</script>

<template>
  <aside v-show="!blocked" class="signal-visit" :class="{ shown, left }" :inert="!shown" aria-label="普瑞赛斯">
    <div class="dial" aria-hidden="true"><i /></div>
    <PriestessPortrait view="cameo" :face="face" :level="level" :paused="blocked"
      :vocal="chatting ? chatMouth : singing && !bubble.visible.value ? vocal : undefined"
      @ready="emit('ready')" @failed="emit('close')" />
    <div class="trace" aria-hidden="true" />
    <button type="button" class="touch-area" aria-label="戳戳普瑞赛斯，右键打开菜单"
      @click.stop="poke" @contextmenu.stop.prevent="openMenu" />
    <div v-if="!chatting" class="voice-anchor">
      <WeatherBubble :visible="!!forecast" :weather-data="forecast" :care-text="care"
        :placement="left ? 'right' : 'left'" :vertical-offset="0" @close="forecast = null" />
      <SpeechBubble :writer="speaker" :visible="!forecast && speaker.visible.value && (speaker === bubble || speaker.isMusicMode())" :mode="speaker.mode.value"
        :text="speaker.text.value" :emoji="speaker.emoji.value" :emoji-label="speaker.emojiLabel.value"
        :original="speaker.original.value" :translation="speaker.translation.value"
        :placement="left ? 'right' : 'left'" :vertical-offset="0" :horizontal-offset="0" />
    </div>
    <div v-else class="voice-anchor chat-anchor">
      <CameoChat :scene="scene" @close="toggleChat" @pose="chatPose" />
    </div>
    <button class="shrink" type="button" aria-label="变回像素形态" title="变回像素形态" @click="emit('close')">
      <Minimize2 :size="16" />
    </button>
  </aside>
  <ContextMenu :show="!!menu && shown" :items="items" :x="menu?.x ?? 0" :y="menu?.y ?? 0" @close="menu = undefined" />
  <MemoryNotebook :visible="notebook && shown" @close="notebook = false" />
</template>

<style scoped>
.signal-visit {
  position: fixed; z-index: 52; bottom: 0; right: 1vw;
  height: min(68dvh, 660px, 79vw); aspect-ratio: .84; isolation: isolate;
  pointer-events: none; user-select: none; opacity: 0; translate: 0 5%;
  transition: opacity .4s ease, translate .45s ease-in;
}
.left { right: auto; left: 1vw }
.shown { opacity: 1; translate: 0; transition: opacity .45s .1s, translate .72s cubic-bezier(.21,.8,.19,1) }
.priestess-canvas {
  position: relative; filter: drop-shadow(0 8px 14px #20113936);
  clip-path: inset(100% 0 0); transition: clip-path .42s ease-in;
}
.shown .priestess-canvas { clip-path: inset(0); transition: clip-path .62s cubic-bezier(.32,.6,.22,1) }
.dial {
  position: absolute; inset: 2% 6% auto; aspect-ratio: 1;
  border-radius: 50%; border: 1px solid #e3d9ff99;
  background: radial-gradient(closest-side,#876ebe6e,#a190dc33 60%,transparent);
  box-shadow: 0 0 34px #9d83db38, inset 0 0 50px #bb9cff2a;
}
.dial::before, .dial i { content: ''; position: absolute; inset: 5%; border-radius: 50% }
.dial::before {
  background: repeating-conic-gradient(#eee8ffcc 0deg .45deg,transparent .5deg 5deg);
  mask-image: radial-gradient(closest-side,transparent 96%,#000 97%);
}
.dial i { inset: -1px; animation: turn 20s linear infinite }
.dial i::after {
  content: ''; display: block; width: 9px; height: 9px; rotate: 45deg;
  background: #faf5ff; box-shadow: 0 0 8px 2px #b588ff;
}
.dial i::after { position: absolute; left: 50%; top: -4px }
.trace {
  position: absolute; left: 0; right: 0; top: 100%; height: 2px; opacity: 0;
  background: linear-gradient(90deg, transparent,#cdb6ff 25%,white,#cdb6ff 75%,transparent);
  filter: drop-shadow(0 0 5px #b78bff);
}
.shown .trace { animation: sweep .64s cubic-bezier(.32,.6,.22,1) both }
.touch-area {
  position: absolute; inset: 0; width: 100%; height: 100%; background: transparent;
  border: 0; cursor: pointer; touch-action: manipulation;
  clip-path: polygon(40% 5%, 49% 1%, 59% 5%, 65% 18%, 70% 34%, 76% 40%, 84% 64%,
    87% 88%, 76% 80%, 76% 100%, 6% 100%, 17% 76%, 18% 63%, 31% 39%, 35% 15%);
}
.shown .touch-area { pointer-events: auto }
.touch-area:focus-visible { background: hsl(var(--primary) / .12) }
.voice-anchor { position: absolute; top: 19%; right: 71%; width: 0 }
.left .voice-anchor { right: auto; left: 71% }
.left .chat-anchor :deep(.cameo-chat) { left: 0; right: auto }
.voice-anchor :deep(.pet-bubble) { max-width: min(238px, 40vw) }
.shrink {
  position: absolute; top: 7%; right: 12%; display: grid; place-items: center;
  width: 34px; height: 34px; border-radius: 50%; cursor: pointer;
  color: hsl(var(--foreground)); background: var(--cloud-fill);
  box-shadow: 0 2px 10px #20113922; opacity: .45; transition: opacity .18s;
}
.left .shrink { right: auto; left: 12% }
.shown .shrink { pointer-events: auto }
.signal-visit:hover .shrink, .shrink:focus-visible { opacity: 1 }
@keyframes sweep { 0% { opacity: 0 } 32%,72% { opacity: 1 } 100% { top: 0; opacity: 0 } }
@keyframes turn { to { rotate: 360deg } }
@media (prefers-reduced-motion: reduce) {
  .signal-visit, .signal-visit * { animation: none !important; transition: none !important }
}
</style>
