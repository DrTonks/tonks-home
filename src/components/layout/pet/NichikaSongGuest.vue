<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useDocumentVisibility, useElementSize, useMediaQuery, useWindowSize } from '@vueuse/core'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import type { WelcomeActor } from '../welcome/actor'
import SpeechBubble from './SpeechBubble.vue'
import { useSpeechBubble } from './useSpeechBubble'
import { useSpineSinging } from './useSpineSinging'
import { guestHeight } from './nichikaSize'
import { useOutfitClock } from './useOutfitClock'

// Only the portrait and its captions. A guest has no question scheduler,
// phone, drag target, menu or second audio player.
const props = defineProps<{ visible: boolean; greeting: string }>()
const emit = defineEmits<{ departed: [] }>()
const env = usePetEnvStore()
const music = useMusicStore()
const { width: panelWidth } = useElementSize(() => env.dialogPanel, undefined, { box: 'border-box' })
const { width, height } = useWindowSize()
const size = computed(() => guestHeight(width.value, height.value, panelWidth.value))
const bubble = useSpeechBubble()
const { singing, mouth } = useSpineSinging(bubble,
  () => !props.visible || music.currentPerformance?.id !== 'nichika')
const visibility = useDocumentVisibility()
const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
const canvas = ref<HTMLCanvasElement>()
const model = shallowRef<WelcomeActor>()
const { restore } = useOutfitClock(model, () => true)
const failed = ref(false)
const running = computed(() => visibility.value === 'visible' && !reduced.value && props.visible)
const controller = new AbortController()

function fallback() {
  failed.value = true
  model.value?.dispose()
  model.value = undefined
}

onMounted(async () => {
  if (!props.visible) return emit('departed')
  if (reduced.value || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
  const { signal } = controller
  try {
    const [{ loadWelcomeActor }, outfit] = await Promise.all([import('../welcome/actor.js'), restore(signal)])
    if (!canvas.value || signal.aborted) return
    const actor = await loadWelcomeActor(canvas.value, signal, undefined, outfit)
    if (signal.aborted || failed.value) return actor.dispose()
    model.value = actor
  } catch {
    if (!signal.aborted) fallback()
  }
})
watch([model, running], ([actor, active]) => actor?.play(active))
watch([model, singing], ([actor, vocal]) => {
  if (!actor) return
  actor.setVocalTrack(vocal ? mouth : undefined, vocal ? 'song' : 'speech')
  actor.pose(vocal ? 'smile3' : 'smile1', 'smile')
})
// Revealing the lyrics should never restart the arm or mouth animation.
watch([model, singing, () => props.greeting], ([actor, vocal, hello], _, cleanup) => {
  if (actor && hello && !vocal) {
    actor.speaking(true)
    const timer = setTimeout(() => actor.speaking(false), 1650)
    cleanup(() => {
      clearTimeout(timer)
      actor.speaking(false)
    })
  }
})
onBeforeUnmount(() => {
  controller.abort()
  model.value?.dispose()
})
</script>

<template>
  <Transition name="guest" appear @after-leave="emit('departed')">
    <div v-show="visible" class="song-guest" :class="{ 'pet-collapsing': env.isCollapsing }"
      :style="{ '--panel': panelWidth + 'px', height: size + 'px' }" :data-singing="singing">
      <img v-if="!model" alt="" src="/assets/welcome/preview.png" draggable="false" />
      <canvas ref="canvas" :class="{ ready: model }" aria-label="七草日花" @webglcontextlost="fallback"></canvas>
      <SpeechBubble :visible="!!greeting || bubble.visible.value" placement="right"
        :mode="greeting ? 'typing' : bubble.mode.value" :text="greeting"
        :original="bubble.original.value" :translation="bubble.translation.value" />
    </div>
  </Transition>
</template>

<style scoped>
.song-guest {
  --room: calc((100vw - var(--panel)) / 2);
  position: fixed;
  left: 0;
  bottom: 0;
  aspect-ratio: .385;
  pointer-events: none;
  user-select: none;
}
.song-guest img, .song-guest canvas {
  position: absolute;
  left: 50%;
  top: 0;
  translate: -50% 0;
  height: 104%;
  aspect-ratio: .68;
  width: auto;
  max-width: none;
  object-fit: contain;
}
canvas:not(.ready) { opacity: 0; }
.song-guest :deep(.pet-bubble) {
  --caption-width: clamp(120px, var(--room) - 16px, 220px);
  inset: auto auto calc(100% + 4px) max(50%, calc(var(--caption-width) / 2 + 8px)) !important;
  translate: -50% 0;
  max-width: var(--caption-width);
  overflow-wrap: anywhere;
  --bubble-origin: bottom center;
}
.song-guest :deep(.lyric-main), .song-guest :deep(.lyric-sub) {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.song-guest :deep(.tail) {
  inset: 100% auto auto 50%;
  border: 0;
  border-bottom: 1px solid hsl(var(--border));
  border-right: 1px solid hsl(var(--border));
}
.guest-enter-active, .guest-leave-active { transition: transform .48s cubic-bezier(.2,.76,.28,1), opacity .25s; }
.guest-leave-active { transition-timing-function: ease-in; }
.guest-enter-from, .guest-leave-to { transform: translateX(-150%); opacity: 0; }
@media (max-height: 360px) {
  .song-guest :deep(.lyric-main), .song-guest :deep(.lyric-sub) { -webkit-line-clamp: 2; }
}
@media (prefers-reduced-motion: reduce) {
  .guest-enter-active, .guest-leave-active { transition: none; }
}
</style>
