<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { getLyrics } from '@/api/music'
import { currentLyric, parseLRC, type LyricLine } from '@/lib/lrc'
import { useMusicStore } from '@/stores/music'

const music = useMusicStore()
const lines = shallowRef<LyricLine[]>([])
const props = defineProps<{ filename: string }>()
const request = new AbortController()
onBeforeUnmount(() => request.abort())

// The parent keys this component by lyric filename. Pausing keeps the pending
// request and the score, while switching to an uploaded take cancels both.
let loading = false
// A paused singer switch can restore a non-zero playhead before resuming.
watch([() => music.isPlaying, () => music.currentTime > 0], async ([playing, started], previous) => {
  // A failed request can be retried on the next play, never on each timeupdate.
  const restored = started && !previous?.[1]
  if ((!playing && !restored) || loading || lines.value.length) return
  loading = true
  const raw = await getLyrics(props.filename, request.signal)
  loading = false
  if (request.signal.aborted || !raw) return

  // The desktop-only duet score is a potentially large first line. All performers
  // share a regular, timed text track below it. Don't decode pose or mouth data.
  const start = /^\uFEFF?\[tonks-duet-v1:/.test(raw) ? raw.indexOf('\n') + 1 : 0
  lines.value = parseLRC(raw.slice(start))
}, { immediate: true })

// The existing audio clock also handles seeking, repeat and native playback.
// Only the five closest rows change on a cue. Two transparent rows ease in/out.
const active = computed(() => currentLyric(lines.value, music.currentTime))
const activeIndex = computed(() => active.value ? lines.value.indexOf(active.value) : -1)
const group = shallowRef(0)
// On a seek across several cues, replace the window instead of sliding rows
// through new neighbors that are already visible at their destination.
watch(activeIndex, (next, previous) => {
  const first = Math.min(next, previous)
  const rest = lines.value[first]?.end
  const following = lines.value[first + 1]
  if (Math.abs(next - previous) > 1 || (rest !== undefined && following && rest < following.time)) {
    group.value++
  }
})
const rows = computed(() => {
  if (!active.value?.texts.length) return []
  const index = activeIndex.value
  const start = Math.max(0, index - 2)
  return lines.value.slice(start, index + 3).map(({ time, texts }, i) => ({
    time, text: texts[0], translation: texts[1], distance: start + i - index,
  }))
})
</script>

<template>
  <Transition name="lyrics">
    <section v-if="rows.length" class="floating-lyrics" aria-label="同步歌词">
      <div v-for="row in rows" :key="group + '-' + row.time" class="verse"
        :class="{ current: !row.distance, neighbor: Math.abs(row.distance) === 1 }"
        :aria-hidden="row.distance !== 0" :style="{ '--line': row.distance }">
        <span>{{ row.text }}</span>
        <small v-if="row.translation">{{ row.translation }}</small>
      </div>
    </section>
  </Transition>
</template>

<style scoped>
.floating-lyrics {
  position: absolute; inset: 0; pointer-events: none; container-type: size;
  overflow: hidden; text-align: center; user-select: none;
  --lyric: #133654;
  --glow: #f4fbff;
  background: radial-gradient(ellipse at center, #f3faffb8, #f7fbff66 43%, transparent 72%);
}
.night .floating-lyrics {
  --lyric: #ffdfaa;
  --glow: #0b1934;
  background: radial-gradient(ellipse at center, #0f20376b, transparent 70%);
}
.verse {
  position: absolute; top: 50%; width: 100%; padding-inline: 3px;
  --step: clamp(58px, 22cqh, 68px);
  --scale: .78;
  transform: translateY(calc(-50% + var(--line) * var(--step))) scale(var(--scale));
  color: var(--ink); opacity: 0; font-size: clamp(16px, 5.25cqw, 21px);
  line-height: 1.45; font-weight: 550; overflow-wrap: anywhere;
  text-shadow: 0 1px 4px var(--glow), 0 0 14px var(--glow);
}
.verse span, .verse small {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1;
  overflow: hidden; text-wrap: balance;
}
.verse small { display: none; margin-top: 3px; font-size: .7em; font-weight: 500; color: var(--ink); }
.neighbor { opacity: .56; }
.current { --scale: 1; opacity: 1; color: var(--lyric); font-weight: 700; }
.current span { -webkit-line-clamp: 2; }
.current small { display: -webkit-box; opacity: .87; }
@container (min-height: 188px) {
  .verse { --step: clamp(70px, 23cqh, 76px); }
  .current small { -webkit-line-clamp: 2; }
}
@container (max-height: 142px) {
  .verse { font-size: 16px; --step: 36px; }
  .neighbor { opacity: 0; }
}
@supports not (height: 1cqh) {
  .verse { --step: 50px; font-size: 16px; }
  .neighbor { opacity: 0; }
}
@media (prefers-reduced-motion: no-preference) {
  .verse { transition: transform .48s cubic-bezier(.22,.74,.24,1), opacity .35s, color .35s; }
  .lyrics-enter-active, .lyrics-leave-active { transition: opacity .32s; }
  .lyrics-enter-from, .lyrics-leave-to { opacity: 0; }
}
</style>
