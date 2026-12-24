<script setup lang="ts">
import { computed } from 'vue'
import type { MusicFile } from '@/api/music'
import { performancesFor } from '@/lib/performances'
import { useMusicStore } from '@/stores/music'

const props = defineProps<{ song: MusicFile }>()
const music = useMusicStore()
const selected = computed(() => music.performanceFor(props.song.filename))
</script>

<template>
  <span class="singers" role="group" :aria-label="`《${song.title}》切换歌手`">
    <button
      type="button"
      :aria-pressed="!selected"
      :aria-label="`切换到${song.artist}原唱`"
      @click.stop="music.selectPerformance(song.filename, undefined)"
    >{{ song.artist || '原唱' }}</button>
    <button
      v-for="take in performancesFor(song.filename)"
      :key="take.id"
      type="button"
      :aria-pressed="selected?.id === take.id"
      :aria-label="`切换到${take.artist} AI 翻唱`"
      @click.stop="music.selectPerformance(song.filename, take.id)"
    >{{ take.artist }}<small>AI</small></button>
  </span>
</template>

<style scoped>
.singers {
  display: inline-flex;
  align-self: center;
  width: fit-content;
  max-width: 100%;
  align-items: center;
  gap: 1px;
  padding: 2px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1;
  font-weight: 550;
  color: var(--ink, hsl(var(--foreground)));
  background: color-mix(in srgb, currentColor 7%, transparent);
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 150ms, color 150ms;
}
button:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
button:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
button[aria-pressed="true"] {
  color: var(--singer-accent, hsl(var(--color-sky-deep)));
  background: var(--paper, hsl(var(--background) / 85%));
  box-shadow: 0 1px 3px #130d0721;
}
small {
  font: 600 9px/1.2 system-ui;
  border: 1px solid currentColor;
  padding: 0 2px;
  border-radius: 3px;
}
@media (pointer: coarse) {
  button { min-height: 30px; }
}
</style>
