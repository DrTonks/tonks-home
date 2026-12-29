<script setup lang="ts">
import { LoaderCircle, RotateCcw, Volume2 } from 'lucide-vue-next'
import type { useNichikaVoice } from './useNichikaVoice'

defineProps<{ voice: ReturnType<typeof useNichikaVoice> }>()
</script>

<template>
  <button v-if="voice.available.value" class="line-voice" type="button"
    :title="voice.label.value" :aria-label="voice.label.value" @click.stop="voice.toggle">
    <span v-if="voice.playing.value" class="voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
    <LoaderCircle v-else-if="voice.loading.value" class="motion-safe:animate-spin" :size="16" />
    <RotateCcw v-else-if="voice.failed.value || voice.replay.value" :size="16" />
    <Volume2 v-else :size="16" />
  </button>
</template>

<style scoped>
.line-voice {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  gap: 3px;
  margin: -3px -4px -3px 4px;
  vertical-align: middle;
  width: 30px;
  height: 30px;
  padding: 5px;
  background: hsl(var(--primary) / .10);
  cursor: pointer;
  pointer-events: auto;
  border-radius: 12px;
  color: hsl(var(--primary));
  font-size: 12px;
}
.voice-wave {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  width: 15px;
  height: 16px;
}
.voice-wave i {
  width: 2px;
  height: 14px;
  border-radius: 1px;
  background: currentColor;
  animation: pet-voice-pulse .65s ease-in-out infinite alternate;
}
.voice-wave i:nth-child(2) { animation-delay: -.36s; }
.voice-wave i:nth-child(3) { animation-delay: -.62s; }
.voice-wave i:nth-child(4) { animation-delay: -.22s; }
.voice-wave i:nth-child(5) { animation-delay: -.48s; }
@keyframes pet-voice-pulse { from { transform: scaleY(.24); } to { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) {
  .voice-wave i { animation: none; }
  .voice-wave i:nth-child(odd) { height: 7px; }
}
.line-voice:hover, .line-voice:focus-visible { background: hsl(var(--primary) / .2); }
</style>
