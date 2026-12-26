<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useEventListener, useMediaQuery } from '@vueuse/core'
import { Minimize2 } from 'lucide-vue-next'
import PriestessPortrait from './PriestessPortrait.vue'

const props = defineProps<{ shown: boolean; left: boolean }>()
const emit = defineEmits<{ ready: []; close: [] }>()
const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
const farewell = ref(false)
const level = ref(0)
const text = computed(() => farewell.value
  ? '还是变小一点吧。这样就能坐在你身边了。'
  : '怎么，换个样子就认不出我了？')
useEventListener('keydown', e => {
  if (props.shown && e.key === 'Escape') emit('close')
})
watch(() => props.shown, (active, _, cleanup) => {
  if (!active) return
  const start = performance.now()
  const line = setTimeout(() => { farewell.value = true }, 9200)
  const lips = reduce.value ? undefined : setInterval(() => {
    const elapsed = performance.now() - start
    const t = farewell.value ? elapsed - 9200 : elapsed - 650
    level.value = t > 0 && t < (farewell.value ? 3150 : 2450)
      ? .55 * Math.abs(Math.sin(t / 93)) : 0
  }, 70)
  cleanup(() => { clearTimeout(line); clearInterval(lips) })
})
</script>

<template>
  <aside class="signal-visit" :class="{ shown, left }" :inert="!shown" aria-label="普瑞赛斯">
    <div class="dial" aria-hidden="true"><i /></div>
    <PriestessPortrait view="cameo" :face="farewell ? 'smile1' : 'wait'" :level="level"
      @ready="emit('ready')" @failed="emit('close')" />
    <div class="trace" aria-hidden="true" />
    <div class="whisper">
      <span aria-hidden="true" class="spark" />
      <Transition name="line" mode="out-in">
        <span :key="text">{{ text }}</span>
      </Transition>
      <button type="button" aria-label="变回像素形态" title="变回像素形态" @click="emit('close')">
        <Minimize2 :size="16" />
      </button>
    </div>
  </aside>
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
.dial i::after, .spark {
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
.whisper {
  position: absolute; bottom: 9%; right: 63%; width: max-content; max-width: min(285px, 44vw);
  display: flex; gap: 14px; align-items: center; padding: 13px 12px 13px 22px;
  color: #33244b; border: 1px solid #ffffffbf; border-radius: 16px 16px 3px 16px;
  background: #fbf9fff2; box-shadow: 0 8px 26px #22162f29; font-size: 15px; line-height: 1.65; text-wrap: balance;
  opacity: 0; transition: opacity .15s;
}
.left .whisper { right: auto; left: 63%; border-radius: 16px 16px 16px 3px }
:global(.dark .signal-visit .whisper) { color: #f3edff; border-color: #b7a5e066; background: #211c33f5 }
.shown .whisper { opacity: 1; transition-delay: .48s }
.spark { flex-shrink: 0; width: 7px; height: 7px; background: #b999ff }
.whisper button {
  color: inherit; display: grid; place-items: center; flex: 0 0 32px; height: 32px;
  background: #9674ba21; border-radius: 50%; cursor: pointer;
}
.shown .whisper button { pointer-events: auto }
.whisper button:hover { background: #9674ba44 }
.line-enter-active, .line-leave-active { transition: opacity .2s ease }
.line-enter-from, .line-leave-to { opacity: 0 }
@keyframes sweep { 0% { opacity: 0 } 32%,72% { opacity: 1 } 100% { top: 0; opacity: 0 } }
@keyframes turn { to { rotate: 360deg } }
@media (prefers-reduced-motion: reduce) {
  .signal-visit, .signal-visit * { animation: none !important; transition: none !important }
}
</style>
