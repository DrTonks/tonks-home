<script setup lang="ts">
import { computed } from 'vue'
import type { MusicFile } from '@/api/music'
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { isUploadedAiCover } from '@/lib/performances'
import { useMusicStore } from '@/stores/music'

const props = defineProps<{ song: MusicFile; player?: boolean; compact?: boolean }>()
const music = useMusicStore()
const selected = computed(() => music.performanceFor(props.song.filename))
const takes = computed(() => music.performancesFor(props.song.filename))

// When all versions share a duet partner, show who changes on the narrow
// switch. The accessible labels and now-playing line keep both singers.
const compactNames = computed(() => {
  if (!props.compact || !takes.value.length) return undefined
  const names = [props.song, ...takes.value].map(song =>
    song.artist.split(/[,，]/).map(name => name.trim()).filter(Boolean))
  if (!names.every(pair => pair.length === 2)) return undefined
  const common = names[0].find(artist => names.every(pair => pair.includes(artist)))
  if (!common) return undefined
  const labels = names.map(pair => pair.find(artist => artist !== common))
  return !labels.includes(undefined) && new Set(labels).size === labels.length ? labels : undefined
})
</script>

<template>
  <span class="singers" :class="{ player }" role="group" :aria-label="`《${song.title}》切换歌手`">
    <button
      type="button"
      :aria-pressed="!selected"
      :title="isUploadedAiCover(song) ? 'AI 翻唱' : undefined"
      :aria-label="`切换到${song.artist}${isUploadedAiCover(song) ? ' AI 翻唱' : '原唱'}`"
      @click.stop="music.selectPerformance(song.filename, undefined)"
    ><span>{{ compactNames?.[0] || song.artist || '原唱' }}</span><small v-if="!player && isUploadedAiCover(song)">AI</small></button>
    <TooltipProvider>
      <Tooltip v-for="(take, index) in takes" :key="take.id" :disabled="!player || !take.isAiCover">
        <TooltipTrigger as-child>
          <button
            type="button"
            :aria-pressed="selected?.id === take.id"
            :aria-label="`切换到${take.artist}${take.isAiCover ? ' AI 翻唱' : ''}`"
            @click.stop="music.selectPerformance(song.filename, take.id)"
          ><span>{{ compactNames?.[index + 1] || take.artist }}</span><small v-if="!player && take.isAiCover">AI</small></button>
        </TooltipTrigger>
        <TooltipContent v-if="player && take.isAiCover" side="top" :side-offset="30">AI 翻唱</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  </span>
</template>

<style scoped>
.singers {
  display: inline-flex;
  overflow-x: auto;
  scrollbar-width: thin;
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
/* The compact player uses the secondary artist tone, not the title accent. */
.player {
  --singer-accent: color-mix(in srgb, hsl(var(--color-mint-deep)) 70%, hsl(var(--foreground)));
  color: hsl(var(--muted-foreground));
  background: color-mix(in srgb, var(--singer-accent) 9%, hsl(var(--background) / 45%));
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: .04em;
}
:is(.dark) .player {
  --singer-accent: color-mix(in srgb, hsl(var(--color-mint-deep)) 18%, hsl(var(--foreground)));
}
.player button {
  border-radius: inherit;
  padding-inline: 10px;
}
.player button[aria-pressed="true"] {
  font-weight: 600;
  box-shadow: 0 1px 3px hsl(var(--foreground) / 10%);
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
