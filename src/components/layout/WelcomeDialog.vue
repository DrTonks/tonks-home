<script setup lang="ts">
import { defineAsyncComponent, computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowUpRight, ChevronsRight, Volume2, VolumeX } from 'lucide-vue-next'
import { setCookiePreference } from '@/lib/cookiePreference'
import { syncExistingCommunityIdentity } from '@/lib/community-identity'
import { syncFriendApplicationTokens } from '@/lib/friend-application-tracking'
import { WELCOME_VERSION, hasWelcomeConsent, markWelcomeSeen, isWelcomePreview, shouldShowWelcome, resolveWelcome, loadWelcomeVoice } from '@/lib/welcomePolicy'
import { makeCues } from './welcome/typewriter'
import type { WelcomeWeather } from './welcome/weather'
import ClickSparkles from './welcome/ClickSparkles.vue'
import { lines } from './welcome/lines'
import type { WelcomeActor } from './welcome/actor'

const WelcomePet = defineAsyncComponent(() => import('./welcome/WelcomePet.vue'))
const props = defineProps<{ avatar?: HTMLElement }>()
const emit = defineEmits<{ opened: []; ready: [] }>()
const preview = isWelcomePreview()
const stage = ref<HTMLDialogElement>()
const canvas = ref<HTMLCanvasElement>()
const visible = ref(false)
const withVoice = ref(false)
const muted = ref(false)
const voiceBlocked = ref(false)
const voiceLabel = computed(() => voiceBlocked.value ? 'AI 合成语音 · 点击播放本句'
  : muted.value ? 'AI 合成语音 · 点击开启声音' : 'AI 合成语音 · 点击静音')
const seatReady = ref(false)
const index = ref(0)
const line = computed(() => lines[index.value]!)
const nichika = computed(() => 'pose' in line.value)
const cue = computed(() => line.value.cue)
const voiceHint = computed(() => cue.value === 'welcome' && voiceBlocked.value && !voice?.openingStarted)
const choosing = computed(() => cue.value === 'cookies')
const declined = computed(() => cue.value === 'declined')
const fork = lines.findIndex(item => item.cue === 'cookies')
const tour = lines.findIndex(item => item.cue === 'tour')
const leaving = ref(false)
const left = ref(false)
const spotlight = ref(false)
const gestureHint = ref(false)
let avatarSpin: Animation | undefined
let guideTimer = 0
function positionGesture() {
  const dialog = stage.value
  const target = dialog?.closest('main')?.querySelector('[data-welcome-gesture]')
  if (!dialog || !target) return
  const rect = target.getBoundingClientRect()
  dialog.style.setProperty('--hand-x', rect.left + rect.width / 2 + 'px')
  dialog.style.setProperty('--hand-y', rect.top + rect.height / 2 + 'px')
  gestureHint.value = true
}

// The two phrases in tour.mp3 start at ~0.8s and ~9.38s including its lead-in.
// With no voice, or when manually revealing a line, follow the visible words.
function guide(force = false) {
  clearTimeout(guideTimer)
  if (closing || disposed || document.hidden || cue.value !== 'tour' || gestureHint.value) return
  const seconds = force || reduced.matches ? undefined : voice?.time()
  const text = full.value.slice(0, end.value)
  if (!spotlight.value && (seconds === undefined ? text.includes('头像') : seconds >= .8)) {
    spotlight.value = true
    if (!reduced.matches) {
      avatarSpin = props.avatar?.animate([{ rotate: '0deg' }, { rotate: '-360deg' }],
        { duration: 1150, easing: 'cubic-bezier(.37,0,.63,1)' })
    }
  }
  if (seconds === undefined ? text.includes('手势控制') : seconds >= 9.38) {
    positionGesture()
    if (gestureHint.value) window.addEventListener('resize', positionGesture)
  } else if (complete.value && seconds !== undefined) {
    // The Chinese typewriter may finish well before the spoken Japanese.
    guideTimer = window.setTimeout(guide, Math.max(40, Math.min(400, ((spotlight.value ? 9.38 : .8) - seconds) * 1000)))
  }
}
function clearGuide() {
  clearTimeout(guideTimer)
  window.removeEventListener('resize', positionGesture)
  gestureHint.value = false
  avatarSpin?.cancel()
  avatarSpin = undefined
}
const sparkles = ref<InstanceType<typeof ClickSparkles>>()
const full = ref('')
const end = ref(0)
const complete = computed(() => end.value === full.value.length)
let cues: ReturnType<typeof makeCues> = []
let cursor = 0
let declineTimer = 0
let voice: ReturnType<typeof import('./welcome/voicePreview').createWelcomeVoice> | undefined
let weather: WelcomeWeather | undefined
let readWeather: (() => WelcomeWeather) | undefined
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
const sprite = ref('happy')
const live = ref(false)
const still = ref(false)
const showStill = ref(false)
const loading = new AbortController()
let actor: WelcomeActor | undefined
let started = false
const assetRoot = '/assets/welcome/'
let disposed = false
let closing = false
let frame = 0
let fallback = 0
let releaseActor: (() => void) | undefined
const firstLinePainted = new Promise<void>(resolve => { releaseActor = resolve })
let paintFrame = 0
function allowActor() {
  releaseActor?.()
  releaseActor = undefined
}
let start = 0
let elapsed = 0

function nextRecording() {
  const next = lines[index.value + 1]
  if (!next || next.cue === 'declined' || (next.cue === 'cookies' && hasWelcomeConsent())) return
  if (next.cue !== 'weather') return next.cue
  const forecast = weather ?? readWeather?.()
  if (forecast && forecast.kind !== 'unavailable') return forecast.clip ?? forecast.kind
}

function speakLine() {
  const clip = cue.value === 'weather' ? weather?.clip ?? weather?.kind : cue.value
  if (clip) voice?.speak(clip, nextRecording)
}

function finishFarewell() {
  // A fast page change initiates the same walk/sit/fade via changeLine().
  if (!closing && !disposed && cue.value === 'farewell' && complete.value && !voice?.playing()) {
    leaving.value = true
  }
}

function toggleVoice() {
  if (closing || !voice) return
  if (voiceBlocked.value) return voice.unlock()
  muted.value = !muted.value
  voice.setMuted(muted.value)
  if (!muted.value) {
    voice.warm()
    if (!voice.playing()) speakLine()
  }
  finishFarewell()
  // A silent tour follows the visible text instead of a paused audio clock.
  if (cue.value === 'tour') guide()
}

// A blog decision made in another tab must not cut the homepage tour short
// on acceptance or replay the Cookie question when we regain visibility.
let visibilityCheck = 0
async function onVisibility() {
  const check = ++visibilityCheck
  if (!document.hidden && !preview && !declined.value && !closing) {
    const show = await resolveWelcome(true)
    if (check !== visibilityCheck || disposed || closing) return
    if (!show && !declined.value) return dismiss()
    if (choosing.value && hasWelcomeConsent()) return finishTour()
  }
  updateMotion()
}

function updateMotion() {
  cancelAnimationFrame(frame)
  const active = !closing && !disposed && !document.hidden && !reduced.matches
  actor?.play(active && nichika.value)
  start = 0
  voice?.visibility()
  if (active && complete.value) guide()
  if (active) frame = requestAnimationFrame(tick)
  if (reduced.matches && !closing && !disposed) {
    sprite.value = 'happy'
    reveal()
  }
}

function reveal(manual = false) {
  cursor = cues.length
  end.value = full.value.length
  actor?.speaking(false)
  if (choosing.value && document.activeElement?.closest('.advance-hit')) {
    stage.value?.focus({ preventScroll: true })
  }
  if (releaseActor && !paintFrame) {
    paintFrame = requestAnimationFrame(() => {
      paintFrame = requestAnimationFrame(allowActor)
    })
  }
  finishFarewell()
  if (cue.value === 'tour') guide(manual)
  if (declined.value && !declineTimer) {
    // Count visible time only. Audio is paused and browsers throttle background timers.
    let remaining = 7800
    let last = performance.now()
    function finish() {
      if (closing || disposed) return
      const now = performance.now()
      if (!document.hidden) remaining -= Math.min(now - last, 250)
      last = now
      if (document.hidden || (voice?.playing() && remaining > 0)) {
        declineTimer = window.setTimeout(finish, document.hidden ? 1000 : 150)
      } else void dismiss()
    }
    declineTimer = window.setTimeout(finish, 1550)
  }
}

function tick(now: number) {
  elapsed += start ? Math.min(100, now - start) : 0
  start = now
  if (!complete.value) {
    while (cursor < cues.length && cues[cursor]!.time <= elapsed) {
      end.value = cues[cursor++]!.end
    }
    if (cue.value === 'tour' && !complete.value) guide()
    if (complete.value) reveal()
    else if (nichika.value) actor?.speaking(cursor > 0 && !cues[cursor - 1]!.pause)
  }
  if (!nichika.value && !leaving.value) {
    const blink = Math.abs(elapsed % 3900 - 2650)
    sprite.value = elapsed < 1300 ? 'happy' : blink < 78 ? 'blink'
      : blink < 115 ? 'almostClosed' : blink < 158 ? 'halfClosed' : 'idle'
  } else if (complete.value) return
  frame = requestAnimationFrame(tick)
}

function pose() {
  const current = line.value
  actor?.setVocalTrack(nichika.value ? voice?.mouth : undefined)
  if ('pose' in current) actor?.pose(current.pose, current.lip)
  updateMotion()
}

function finishTour() {
  if (!preview) markWelcomeSeen()
  return dismiss()
}

function changeLine(next: number) {
  if (closing || next < 0 || next >= lines.length) return
  // Check again here, independently of prefetch. Ordinary advance, keyboard
  // navigation and Skip all use the same boundary before the Cookie branch.
  if (next === fork && hasWelcomeConsent()) return finishTour()
  stage.value?.focus({ preventScroll: true })
  clearGuide()
  index.value = next
  const current = line.value
  full.value = current.text
  if ('unavailable' in current) {
    // Freeze once, so a late reply never replaces a partially displayed line.
    weather ??= readWeather?.() ?? { kind: 'unavailable', text: '' }
    full.value = weather.kind === 'unavailable' ? current.unavailable
      : current.text.replace('{weather}', weather.text)
  }
  end.value = 0
  speakLine()
  elapsed = cursor = 0
  cues = makeCues(full.value)
  if (!nichika.value) {
    leaving.value = false
    left.value = false
  } else {
    leaving.value = true
    if (!actor && !fallback) {
      fallback = window.setTimeout(() => { if (!actor) showStill.value = true }, 550)
    }
    if (releaseActor && !paintFrame) paintFrame = requestAnimationFrame(allowActor)
  }
  if (next <= tour) spotlight.value = false
  pose()
}

function advance() {
  if (closing || declined.value) return
  if (voice?.startOpening()) return
  voice?.warm()
  if (!complete.value) return reveal(true)
  if (!choosing.value) changeLine(index.value + 1)
}
function skip() {
  if (declined.value) return dismiss()
  voice?.warm()
  if (!choosing.value) changeLine(fork)
  if (!closing) reveal()
}
function choose(allowed: boolean) {
  if (closing || !choosing.value || !complete.value) return
  if (!preview) {
    setCookiePreference(allowed, WELCOME_VERSION)
    if (allowed) {
      syncExistingCommunityIdentity()
      syncFriendApplicationTokens()
    }
    markWelcomeSeen()
  }
  if (allowed) void dismiss()
  else {
    voice?.warm()
    changeLine(fork + 1)
  }
}

let reaction: Animation | undefined
function poke(e: MouseEvent) {
  if (!nichika.value || reduced.matches) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  sparkles.value?.burst(e.detail ? e.clientX : rect.x + rect.width / 2, e.detail ? e.clientY : rect.y + rect.height * .35)
  reaction?.cancel()
  reaction = canvas.value?.parentElement?.animate([
    { translate: '0 0' }, { translate: '0 -7px', offset: .35 }, { translate: '0 0' },
  ], { duration: 320, easing: 'ease-out' })
}

function useStill() {
  if (disposed || closing) return
  clearTimeout(fallback)
  live.value = false
  showStill.value = true
  actor?.dispose()
  actor = undefined
}

async function prepare() {
  if (closing || disposed) return
  if (reduced.matches || saveData) return useStill()
  if (started) return
  started = true
  try {
    const { loadWelcomeActor } = await import('./welcome/actor.js')
    if (!canvas.value || closing || disposed) return
    actor = await loadWelcomeActor(canvas.value, loading.signal, firstLinePainted)
    if (closing || disposed) {
      actor.dispose()
      actor = undefined
      return
    }
    clearTimeout(fallback)
    pose()
    live.value = !reduced.matches
  } catch {
    useStill()
  }
}

function motionChange() {
  if (reduced.matches) {
    avatarSpin?.cancel()
    live.value = false
    showStill.value = true
  } else if (actor) {
    live.value = true
  } else {
    void prepare()
  }
  pose()
}

function key(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || declined.value) return
  if (event.target === stage.value && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    advance()
  }
  if (event.key === 'ArrowLeft') changeLine(index.value - 1)
  if (event.key === 'ArrowRight') advance()
}

async function dismiss() {
  if (closing || disposed) return
  closing = true
  clearGuide()
  voice?.dispose()
  voice = undefined
  clearTimeout(declineTimer)
  updateMotion()
  const dialog = stage.value
  if (dialog?.animate && !reduced.matches) {
    dialog.classList.add('closing')
    await dialog.animate([{opacity: 1}, {opacity: 0}], { duration: 270, fill: 'forwards' })
      .finished.catch(() => {})
  }
  if (disposed) return
  dialog?.close()
  // Only after the modal has left can HomeDrift start its batch and HomeView restore expansion.
  emit('ready')
}

let kickoff = 0
onMounted(() => {
  if (!shouldShowWelcome() || typeof stage.value?.showModal !== 'function') return emit('ready')
  visible.value = true
  stage.value.showModal()
  changeLine(0)
  emit('opened')
  void loadWelcomeVoice()?.then(module => {
    if (disposed || closing) return
    module.primeWelcomeVoice()
    voice = module.createWelcomeVoice({
      blocked(value) {
        voiceBlocked.value = value
        if (value) finishFarewell()
      },
      ended: finishFarewell,
    })
    withVoice.value = true
    // A fast skip may already have advanced beyond the opening.
    if (navigator.userActivation?.isActive) voice.warm()
    speakLine()
    if (nichika.value) actor?.setVocalTrack(voice.mouth)
  }).catch(() => { /* Text remains usable if voice resources are unavailable. */ })
  // Reuse the pet's weather cache. Skip this import on mobile or repeat visits.
  void import('./welcome/weather').then(module => {
    if (disposed || closing) return
    readWeather = module.getWelcomeWeather
    module.prepareWelcomeWeather()
  }).catch(() => { /* offline copy uses the fallback line */ })
  document.addEventListener('visibilitychange', onVisibility)
  reduced.addEventListener('change', motionChange)
  kickoff = requestAnimationFrame(() => {
    kickoff = requestAnimationFrame(() => { void prepare() })
  })
})
onBeforeUnmount(() => {
  disposed = true
  clearGuide()
  voice?.dispose()
  clearTimeout(declineTimer)
  reaction?.cancel()
  cancelAnimationFrame(kickoff)
  cancelAnimationFrame(paintFrame)
  allowActor()
  cancelAnimationFrame(frame)
  clearTimeout(fallback)
  document.removeEventListener('visibilitychange', onVisibility)
  reduced.removeEventListener('change', motionChange)
  loading.abort()
  actor?.dispose()
  stage.value?.close?.()
})
</script>

<template>
  <dialog ref="stage" class="welcome" :class="{ spotlight, 'guide-gesture': gestureHint }" aria-label="欢迎来访" @cancel.prevent="skip" @keydown="key">
    <template v-if="visible">
      <div class="veil"></div>
      <WelcomePet v-if="!left" :sprite="sprite" :leaving="leaving" @seat-ready="seatReady = $event" @left="left = true" />
      <button v-if="!choosing && !declined" type="button" class="skip" @click="skip">
        跳过 <ChevronsRight :size="17" />
      </button>
      <section class="scene" :class="{ second: nichika }">
        <div class="idol" :class="{ waiting: !live && !still }">
          <img v-if="showStill" :src="assetRoot + 'preview.png'" alt="" :class="{ shown: still && !live }" @load="still = true" />
          <canvas ref="canvas" aria-hidden="true" :class="{ shown: live }" @webglcontextlost="useStill"></canvas>
          <button v-if="nichika" type="button" class="poke" aria-label="戳戳七草日花" @click="poke" />
        </div>
        <div class="speech" :class="{ final: choosing, 'with-note': cue === 'weather' || cue === 'welcome', 'seat-ready': seatReady }">
          <span class="speaker">{{ nichika ? '七草日花' : '普瑞赛斯' }}
            <button v-if="withVoice" type="button" class="voice-switch" aria-label="公告语音"
              :aria-pressed="!muted && !voiceBlocked" :title="voiceLabel" @click="toggleVoice">
              <VolumeX v-if="muted || voiceBlocked" :size="18" aria-hidden="true" />
              <Volume2 v-else :size="18" aria-hidden="true" />
            </button>
          </span>
          <span id="welcome-line" class="sr-only" aria-live="polite" aria-atomic="true">{{ full }}</span>
          <span :key="index" class="line" aria-hidden="true">{{ full.slice(0, end) }}<span class="unread">{{ full.slice(end) }}</span></span>
          <small v-if="voiceHint" class="speech-note voice-hint" role="status">点击名字右侧的扬声器，即可播放语音</small>
          <small v-else-if="cue === 'weather'" class="speech-note weather-source">天气由 IP 估算，结果在本机和服务器短时缓存</small>
          <button v-if="!declined && (!choosing || !complete)" class="advance-hit" type="button"
            :aria-label="voiceHint ? '播放开场语音' : complete ? '下一句' : '显示整句'" aria-describedby="welcome-line" @click="advance">
            <span v-if="complete" class="advance" aria-hidden="true" />
          </button>
        </div>
        <template v-if="choosing && complete">
          <div class="choice-info">
            <a class="blog" href="https://blog.tonks.top" rel="noopener noreferrer" target="_blank">
              逛逛博客 <ArrowUpRight :size="14" />
            </a>
            <small>Cookie 跨站同步主题、访客资料和友链进度，并用于访问统计。</small>
          </div>
          <div class="choices">
            <button type="button" @click="choose(false)">拒绝</button>
            <button type="button" @click="choose(true)">我知道了</button>
          </div>
        </template>
      </section>
      <ClickSparkles ref="sparkles" />
    </template>
  </dialog>
</template>

<style scoped src="./welcome/scene.css"></style>
