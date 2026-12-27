<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDocumentVisibility, useMediaQuery } from '@vueuse/core'
import { BLINK_FRAMES, FRAMES } from '../state'
import PriestessPortrait from '../PriestessPortrait.vue'
import type { Phase, Pose } from './usePhone'

const props = defineProps<{
  phase: Phase
  chat: boolean
  incoming: boolean
  unknown: boolean
  expression: Pose
  voiceLevel: () => number
  textSpeech: boolean
}>()
const visible = useDocumentVisibility()
const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
const animate = computed(() => visible.value === 'visible' && !reduce.value)
const human = ref(false)
const failed = ref(false)
watch(() => props.unknown, () => { human.value = false })
const blink = ref(false)
const level = ref(0)
const voice = computed(() => props.phase === 'live' || props.textSpeech)
const frame = computed(() => {
  if (props.expression === 'smile3' || props.expression === 'smile1' && (props.textSpeech || props.phase === 'live')) return FRAMES.happy
  if (props.expression.startsWith('think') && !level.value) return BLINK_FRAMES.halfClosed
  return blink.value ? BLINK_FRAMES.closed : FRAMES.idle
})

// Use the existing PCM playback clock. Never sample the microphone for her voice.
watch(() => animate.value && voice.value, (active, _, cleanup) => {
  level.value = 0
  if (!active) return
  const interval = window.setInterval(() => {
    level.value = props.textSpeech ? Math.abs(Math.sin(performance.now() / 95)) * .6 : props.voiceLevel()
  }, 70)
  cleanup(() => window.clearInterval(interval))
}, { immediate: true })
watch(() => animate.value && !human.value && !props.unknown && props.phase !== 'ended', (active, _, cleanup) => {
  blink.value = false
  if (!active) return
  let timer: number
  const next = () => {
    blink.value = !blink.value
    timer = window.setTimeout(next, blink.value ? 155 : 2900 + Math.random() * 2600)
  }
  timer = window.setTimeout(next, 2100)
  cleanup(() => window.clearTimeout(timer))
}, { immediate: true })

const bars = [2, 3, 2, 5, 9, 4, 6, 13, 8, 3, 10, 18, 8, 13, 5, 3, 9, 5, 3, 6, 2, 4, 2]
</script>

<template>
  <div class="signal" :class="[phase, { chat, unknown, human, reveal: incoming && phase === 'live' }]" aria-hidden="true">
    <div class="mesh" />
    <div class="scope">
      <div class="dial-marks" />
      <div class="orbit" />
      <div class="crosshair" />
      <div v-if="unknown" class="echo">
        <div class="radio" />
        <div class="star" />
      </div>
      <div v-else class="figure" :class="{ surprise: expression === 'surp1' }">
        <img :src="frame" draggable="false" alt="">
        <i v-if="level > .045" class="mouth" :class="{ open: level > .21 }" />
      </div>
    </div>
    <!-- Keep the identity private until the incoming handshake has completed. -->
    <div v-if="!unknown && !failed" class="portrait">
      <PriestessPortrait :view="chat ? 'chat' : 'video'" :face="expression" :level="level"
        @ready="human = true" @failed="failed = true; human = false" />
    </div>
    <div v-if="phase !== 'chat' && phase !== 'ended'" class="frequency" :style="{ '--voice': Math.min(1, level * 2.4) }">
      <i v-for="(height, index) in bars" :key="index" :style="{ height: height * .54 + 'cqw', animationDelay: index * -.17 + 's' }" />
    </div>
  </div>
</template>

<style scoped>
.signal {
  position: absolute; inset: 0; pointer-events: none; overflow: hidden; isolation: isolate;
  background: radial-gradient(ellipse at 50% 42%, #514071 0,#251e40 41%,#110f21 76%);
  color: #dfd1ff;
}
.mesh, .mesh::after, .mesh::before { position: absolute; inset: 0; content: '' }
.mesh {
  background-image: linear-gradient(#c6b2ff12 1px,transparent 1px),linear-gradient(90deg,#c6b2ff12 1px,transparent 1px);
  background-size: 8.5cqw 8.5cqw; background-position: center;
  mask-image: linear-gradient(transparent 6%,#000 29%,#000 62%,transparent 85%);
}
.mesh::before {
  background: repeating-linear-gradient(180deg,#edf0ff0c 0 1px,transparent 1px 4px);
}
.mesh::after {
  background: linear-gradient(transparent,#aa96ff16 96%,#c5b5ff66);
  height: 16%; animation: scan 6s linear infinite;
}
.scope {
  position: absolute; width: 80%; aspect-ratio: 1; left: 10%; top: 42%; translate: 0 -50%;
  border: 1px solid #dbceff42; border-radius: 50%;
  box-shadow: 0 0 5cqw #b28dff16,inset 0 0 6cqw #9655fc14;
}
.dial-marks, .orbit, .echo, .radio, .star { position: absolute; border-radius: 50% }
.dial-marks {
  inset: -6%;
  background: repeating-conic-gradient(#dccfff91 0 .55deg,transparent .55deg 4deg);
  mask-image: radial-gradient(closest-side,transparent 93%,black 94% 97%,transparent 98%);
}
.orbit {
  inset: 10%; border: 1px dashed #decaff61;
  animation: orbit 50s linear infinite;
}
.orbit::before, .orbit::after {
  content: ''; position: absolute; width: 1.8cqw; height: 1.8cqw; background: #eee7ff;
  box-shadow: 0 0 3cqw 1cqw #ad8cffa1; transform: rotate(45deg);
}
.orbit::before { top: 49%; left: -.9cqw }
.orbit::after { right: -.9cqw; bottom: 49% }
.crosshair::before, .crosshair::after {
  content: ''; position: absolute; inset: 50% -12% auto; height: 1px;
  background: linear-gradient(90deg,transparent,#c1aeff80 12%,transparent 38% 62%,#c1aeff80 88%,transparent);
}
.crosshair::after { transform: rotate(90deg) }
.echo { inset: 23%; background: radial-gradient(#e4d5ffad, #b996ff35 35%, transparent 68%) }
.radio, .radio::before, .radio::after { position: absolute; inset: 0; border-radius: 50%; border: 1px solid #c9b6ff99 }
.radio::before, .radio::after { content: ''; animation: radiate 2.8s ease-out infinite }
.radio::after { animation-delay: -1.4s }
.star {
  inset: 14%; background: #f9f4ff;
  clip-path: polygon(50% 0,58% 40%,84% 50%,58% 60%,50% 100%,42% 60%,16% 50%,42% 40%);
}
.echo::after {
  content: ''; position: absolute; inset: 38%; border: 1px solid #fff;
  rotate: 45deg; box-shadow: 0 0 3cqw #ded0ff;
}
.opening .orbit { animation-duration: 2s }
.opening .star { animation: pulse .62s ease-in-out infinite alternate }
.figure {
  position: absolute; width: 60%; aspect-ratio: 150 / 226; top: 50%; left: 50%; translate: -50% -50%;
  animation: breathe 4.8s ease-in-out infinite; transform-origin: bottom;
}
.figure img {
  display: block; width: 100%; height: 100%; object-fit: contain;
  filter: drop-shadow(0 1.8cqw 1.8cqw #100a24b3) drop-shadow(0 0 1.2cqw #cdb1ff70);
}
.reveal .figure { animation: sync .48s ease-out both, breathe 4.8s .5s ease-in-out infinite }
.surprise img { animation: lift .48s ease-out }
.mouth {
  position: absolute; width: 3.8%; height: 1%; background: #8f4b5b;
  top: 44%; left: 49%; translate: -50% 0; border-radius: 1px;
}
.mouth.open { height: 1.85%; background: linear-gradient(#783e50 55%,#ec94a0 55%); width: 4.5% }
.portrait {
  position: absolute; inset: 19% 0 6%;
  mask-image: linear-gradient(#000 53%, #0007 68%, transparent 96%);
  opacity: 0; transform: translateY(3%) scale(.96); transform-origin: 50% 40%;
  transition: opacity .38s ease .08s, transform .57s cubic-bezier(.2,.7,.2,1);
}
.chat .portrait { inset: 16% 0 48%; mask-image: none }
.figure { transition: opacity .24s, filter .28s }
.human .figure { opacity: 0; filter: brightness(1.8); animation: none }
.human .portrait { opacity: 1; transform: none }
.human .scope { opacity: .66; transition: opacity .44s }
.human .frequency { color: white }
.frequency {
  position: absolute; display: flex; width: 100%; height: 5cqh; top: 66%; justify-content: center;
  align-items: center; gap: .95cqw; color: #dccbff;
}
.frequency::after, .frequency::before {
  content: ''; width: 14%; height: 1px; background: linear-gradient(90deg,transparent,#d4bfff99);
}
.frequency::after { transform: scaleX(-1) }
.frequency i {
  width: .7cqw; background: currentColor; border-radius: .4cqw; transform: scaleY(.36);
  box-shadow: 0 0 1.4cqw #b995ff80;
}
.unknown .frequency i { animation: pulse 1.3s ease-in-out infinite alternate }
.live .frequency i { transform: scaleY(calc(.12 + var(--voice))); transition: transform 80ms linear }
.chat .scope { top: 31%; width: 58%; left: 21% }
.chat .figure { width: 58% }
.ended .scope { opacity: .45 }
@keyframes sync {
  0% { opacity: 0; clip-path: inset(49% 0) }
  38% { opacity: .85; clip-path: inset(12% 0) }
  100% { opacity: 1; clip-path: inset(-20%) }
}
@keyframes radiate { from { scale: .8; opacity: .85 } to { scale: 1.8; opacity: 0 } }
@keyframes pulse { from { transform: scaleY(.26) } to { transform: scaleY(1) } }
@keyframes scan { from { translate: 0 -100% } to { translate: 0 625% } }
@keyframes orbit { to { transform: rotate(360deg) } }
@keyframes breathe { 50% { scale: 1.004 1.018 } }
@keyframes lift { 42% { translate: 0 -3% } }
@media (max-height: 540px) {
  .scope { width: 62%; left: 19%; top: 40% }
  .chat .scope { width: 47%; left: 26.5%; top: 28% }
  .portrait { top: 14% }
  .chat .portrait { top: 12% }
  .frequency { top: 64% }
}
@media (prefers-reduced-motion: reduce) {
  .signal *, .signal *::before, .signal *::after { animation: none !important; transition: none !important }
  .mesh::after { display: none }
}
</style>
