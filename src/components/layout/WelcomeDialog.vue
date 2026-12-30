<script setup lang="ts">
import { defineAsyncComponent, computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowUpRight, ChevronsRight, Volume2, VolumeX } from 'lucide-vue-next'
import { dailyVoice, setDailyVoice } from './pet/dailyVoicePreference'
import { setCookiePreference } from '@/lib/cookiePreference'
import { syncExistingCommunityIdentity } from '@/lib/community-identity'
import { syncFriendApplicationTokens } from '@/lib/friend-application-tracking'
import { WELCOME_VERSION, hasWelcomeConsent, markWelcomeSeen, isWelcomePreview, shouldShowWelcome, resolveWelcome, loadWelcomeVoice } from '@/lib/welcomePolicy'
import { extraMotions } from './pet/nichikaMotions'
import { expressionAt, expressions, tourPhase } from './welcome/performance'
import { makeCues } from './welcome/typewriter'
import type { WelcomeWeather } from './welcome/weather'
import ClickSparkles from './welcome/ClickSparkles.vue'
import { firstRecordedLine, lines, recordingFor } from './welcome/lines'
import type { WelcomeActor } from './welcome/actor'

const WelcomePet = defineAsyncComponent(() => import('./welcome/WelcomePet.vue'))
const props = defineProps<{ avatar?: HTMLElement }>()
const emit = defineEmits<{ opened: []; ready: []; previewCards: [visible: boolean] }>()
const preview = isWelcomePreview()
const stage = ref<HTMLDialogElement>()
const canvas = ref<HTMLCanvasElement>()
const visible = ref(false)
const voiceReady = ref(false)
const muted = ref(true)
const voicePlaying = ref(false)
const voiceLabel = computed(() => muted.value ? 'AI 合成语音 · 点击开启声音' : 'AI 合成语音 · 点击静音')
const seatReady = ref(false)
const index = ref(0)
const line = computed(() => lines[index.value]!)
const nichika = computed(() => 'pose' in line.value)
const cue = computed(() => line.value.cue)
const clip = computed(() => recordingFor(cue.value, weather))
const withVoice = computed(() => voiceReady.value && !!clip.value)
const voiceHint = computed(() => withVoice.value && index.value === firstRecordedLine && muted.value)
const choosing = computed(() => cue.value === 'cookies')
const declined = computed(() => cue.value === 'declined')
const fork = lines.findIndex(item => item.cue === 'cookies')
const handoff = ref(false)
let handoffTimer = 0
const cards = ref(false)
const leaving = ref(false)
const left = ref(false)
const spotlight = ref(false)
const gestureHint = ref(false)
let avatarSpin: Animation | undefined
let beats: ReturnType<typeof expressions> = []
let expression: ReturnType<typeof expressionAt>
function positionGesture() {
  const dialog = stage.value
  const target = dialog?.closest('main')?.querySelector('[data-welcome-gesture]')
  if (!dialog || !target) return
  const rect = target.getBoundingClientRect()
  dialog.style.setProperty('--hand-x', rect.left + rect.width / 2 + 'px')
  dialog.style.setProperty('--hand-y', rect.top + rect.height / 2 + 'px')
  gestureHint.value = true
}

function showCards(value: boolean) {
  if (cards.value === value) return
  cards.value = value
  emit('previewCards', value)
}

function guide(seconds?: number) {
  if (cue.value !== 'tour' || gestureHint.value) return
  const phase = reduced.matches ? 3 : tourPhase(elapsed, seconds)
  if (phase >= 1 && !spotlight.value) {
    spotlight.value = true
    if (phase === 1) {
      avatarSpin = props.avatar?.animate([{ rotate: '0deg' }, { rotate: '-360deg' }],
        { duration: 1150, easing: 'cubic-bezier(.37,0,.63,1)' })
    }
  }
  if (phase >= 2) showCards(true)
  if (phase >= 3) {
    positionGesture()
    if (gestureHint.value) window.addEventListener('resize', positionGesture)
  }
}
function clearGuide() {
  clearTimeout(handoffTimer)
  handoff.value = false
  window.removeEventListener('resize', positionGesture)
  gestureHint.value = false
  spotlight.value = false
  showCards(false)
  avatarSpin?.cancel()
  avatarSpin = undefined
}

// Keep the voice clock authoritative even after the Chinese text finishes.
// A stalled download must not hide the tour for silent readers indefinitely.
function perform() {
  if (!nichika.value || closing || disposed || document.hidden) return
  const seconds = voice?.playing() ? voice.time() ?? (elapsed < 1500 ? 0 : undefined) : undefined
  guide(seconds)
  if (!actor || reduced.matches) return
  const beat = expressionAt(beats, full.value.slice(0, end.value), seconds)
  if (!beat || expression === beat) return
  expression = beat
  actor.expression(beat.lip, beat.face)
  if (beat.tilt) actor.tilt?.(beat.tilt, beat.tilt === 'curious' ? 1 : -1)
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
  if (next.cue !== 'weather') return recordingFor(next.cue)
  const forecast = weather ?? readWeather?.()
  if (forecast && forecast.kind !== 'unavailable') return recordingFor(next.cue, forecast)
}

function speakLine() {
  // Backtracking from a voiced page must also stop any pending decode.
  if (!clip.value) return voice?.stop()
  voice?.speak(clip.value, nextRecording)
}

function finishFarewell() {
  // A fast page change initiates the same walk/sit/fade via changeLine().
  if (!closing && !disposed && cue.value === 'farewell' && complete.value && !voice?.playing()) {
    leaving.value = true
  }
}

function toggleVoice() {
  if (closing || !voice || !clip.value) return
  voice.setMuted(!muted.value)
  if (!muted.value && !voice.playing()) speakLine()
  updateMotion()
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
  if (active && complete.value) perform()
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
  if (manual && cue.value === 'tour' && !voice?.playing()) {
    // A fast reader may skip the spin without having to wait for the cards.
    avatarSpin?.finish()
    elapsed = Math.max(elapsed, 1570)
  }
  perform()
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
    if (complete.value) reveal()
    else if (nichika.value) {
      perform()
      actor?.speaking(cursor > 0 && !cues[cursor - 1]!.pause)
    }
  }
  if (!nichika.value && !leaving.value) {
    const blink = Math.abs(elapsed % 3900 - 2650)
    sprite.value = elapsed < 1300 ? 'happy' : blink < 78 ? 'blink'
      : blink < 115 ? 'almostClosed' : blink < 158 ? 'halfClosed' : 'idle'
  } else if (complete.value) {
    perform()
    if (!voice?.playing() && (cue.value !== 'tour' || gestureHint.value || elapsed > 4000)) return
  }
  frame = requestAnimationFrame(tick)
}

function pose() {
  const current = line.value
  actor?.setVocalTrack(nichika.value ? voice?.mouth : undefined)
  if ('pose' in current) {
    expression = beats[0]
    actor?.tilt?.()
    actor?.pose(current.pose, expression?.lip ?? current.lip, expression?.face)
  }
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
  beats = expressions(current.cue, clip.value)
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
  pose()
}

function advance() {
  if (closing || declined.value) return
  if (!complete.value) return reveal(true)
  if (cue.value === 'farewell' && !reduced.matches && !handoff.value) {
    handoff.value = true
    handoffTimer = window.setTimeout(() => changeLine(index.value + 1), 460)
    return
  }
  if (!choosing.value) changeLine(index.value + 1)
}
function skip() {
  if (declined.value) return dismiss()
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
  else changeLine(fork + 1)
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
    actor = await loadWelcomeActor(canvas.value, loading.signal, firstLinePainted, undefined, extraMotions)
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
    voice = module.createWelcomeVoice({
      muted(value) {
        muted.value = value
        if (value) {
          finishFarewell()
          perform()
        }
      },
      playback(active) { voicePlaying.value = active },
      ended: finishFarewell,
    })
    voiceReady.value = true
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
  <dialog ref="stage" class="welcome" :class="{ spotlight, handoff, cards, 'guide-gesture': gestureHint }" aria-label="欢迎来访" @cancel.prevent="skip" @keydown="key">
    <template v-if="visible">
      <div class="veil"></div>
      <WelcomePet v-if="!left && !nichika" :sprite="sprite" :leaving="leaving" @seat-ready="seatReady = $event" @left="left = true" />
      <button v-if="!choosing && !declined" type="button" class="skip" @click="skip">
        跳过介绍 <ChevronsRight :size="17" />
      </button>
      <section class="scene" :class="{ second: nichika }">
        <div class="idol" :class="{ waiting: !live && !still }">
          <img v-if="showStill" :src="assetRoot + 'preview.png'" alt="" :class="{ shown: still && !live }" @load="still = true" />
          <canvas ref="canvas" aria-hidden="true" :class="{ shown: live }" @webglcontextlost="useStill"></canvas>
          <button v-if="nichika" type="button" class="poke" aria-label="戳戳七草日花" @click="poke" />
        </div>
        <div class="speech" :class="{ final: choosing, 'with-note': cue === 'weather' || index === firstRecordedLine, 'seat-ready': seatReady }">
          <span class="speaker">{{ nichika ? '七草日花' : '普瑞赛斯' }}
            <button v-if="withVoice" type="button" class="voice-switch" aria-label="公告语音"
              :aria-pressed="!muted" :data-playing="voicePlaying || undefined" :title="voiceLabel" @click="toggleVoice">
              <VolumeX v-if="muted" :size="18" aria-hidden="true" />
              <Volume2 v-else :size="18" aria-hidden="true" />
            </button>
          </span>
          <span id="welcome-line" class="sr-only" aria-live="polite" aria-atomic="true">{{ full }}</span>
          <span :key="index" class="line" aria-hidden="true">{{ full.slice(0, end) }}<span class="unread">{{ full.slice(end) }}</span></span>
          <small v-if="voiceHint" class="speech-note voice-hint" role="status">点击名字右侧的扬声器，即可播放语音</small>
          <label v-else-if="withVoice && index === firstRecordedLine && !preview" class="speech-note daily-choice" @click.stop>
            <input type="checkbox" :checked="dailyVoice" @change="setDailyVoice(!dailyVoice)" />
            也开启日花桌宠的日常 AI 语音（含切回问候）
          </label>
          <small v-else-if="cue === 'weather'" class="speech-note weather-source">天气由 IP 估算，结果在本机和服务器短时缓存</small>
          <button v-if="!declined && (!choosing || !complete)" class="advance-hit" type="button"
            :aria-label="complete ? '下一句' : '显示整句'" aria-describedby="welcome-line" @click="advance">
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
