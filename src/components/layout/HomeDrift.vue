<script setup lang="ts">
import { readDrift } from '@/lib/driftFeed'
import type { RecommendationCategory } from '@/api/recommendations'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpen, MessageCircle } from 'lucide-vue-next'
import { pickLine, preparePool, readHistory, remember, type Candidate } from '@/lib/drift'

const props = defineProps<{ enabled: boolean; restoring: boolean }>()
const emit = defineEmits<{ diary: [day: string]; inbox: [category?: RecommendationCategory] }>()
type Line = Candidate & { line: string }
const recent = readHistory()
const lines = ref<(Line & { key: number; lane: number; seconds: number })[]>([])
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let disposed = false
let request: AbortController | undefined
let pool: Candidate[] = [],
  key = 0,
  timer = 0,
  refreshAt = 0
let firstBatch = true
let remaining = 0
let nextAt = 0
const introDeadline = performance.now() + 10_000
let busy = false
const paused = ref(document.hidden)
function avatarError(event: Event, entry: Line) {
  const image = event.target as HTMLImageElement
  if (!entry.day && !image.dataset.local) {
    image.dataset.local = '1'
    image.src = entry.avatar + '?fallback=1'
  } else image.hidden = true
}
function canStart() {
  // A slow initial response may finish after automatic expansion. Let only
  // this opening batch through, with all in-flight lines already inert.
  const opening =
    props.restoring && (firstBatch || remaining > 0) && performance.now() < introDeadline
  return (props.enabled || opening) && !document.hidden && !reduced.matches && !disposed
}
function schedule(delay: number) {
  clearTimeout(timer)
  if (canStart()) timer = window.setTimeout(tick, delay)
}
async function tick() {
  if (!canStart() || busy) return
  if (performance.now() >= refreshAt) {
    busy = true
    request = new AbortController()
    const timeout = window.setTimeout(() => request?.abort(), 10000)
    try {
      const items = await readDrift(request.signal)
      pool = preparePool(items)
      refreshAt = performance.now() + (pool.length ? 300_000 : 60_000)
    } catch {
      // Retry later rather than looping over a single diary or a privileged inbox.
      pool = []
      refreshAt = performance.now() + 60_000
    } finally {
      clearTimeout(timeout)
      request = undefined
      busy = false
    }
  }
  if (!canStart()) return
  if (!pool.length) return schedule(Math.max(1000, refreshAt - performance.now()))
  if (document.querySelector('[role="dialog"][data-state="open"]')) return schedule(1100)
  // One moving item per lane. Never queue a backlog behind a hovered item.
  const laneCount = Math.max(1, Math.min(9, Math.floor((innerHeight * 0.39) / 42)))
  const lanes = Array.from({ length: laneCount }, (_, i) => i).filter(
    (n) => !lines.value.some((v) => v.lane === n),
  )
  if (!lanes.length) return schedule(2000)
  const entry = pickLine(pool, recent, new Set(lines.value.map((v) => v.line)))
  if (!entry) {
    remaining = 0
    return schedule(15000)
  }
  if (!remaining) {
    remaining = 1 + Math.floor(Math.random() * (firstBatch ? 3 : 2))
    firstBatch = false
  }
  remember(recent, entry)
  const lane = lanes[Math.floor(Math.random() * lanes.length)]!
  // Separate speed bands so two simultaneous lines never move in lockstep.
  const speed = (lane % 2 ? 96 : 122) + Math.random() * 22
  lines.value.push({
    ...entry,
    lane,
    key: ++key,
    seconds: (innerWidth + Math.min(480, 190 + Array.from(entry.line).length * 15)) / speed,
  })
  remaining--
  // Fit the opening batch into the 1.5 s restore transition on return visits.
  const withinBatch = props.restoring ? 320 : 2000 + Math.random() * 1000
  const delay = remaining ? withinBatch : 7000 + Math.random() * 3000
  nextAt = performance.now() + delay
  schedule(delay)
}
function resume() {
  paused.value = document.hidden
  if (reduced.matches) lines.value = []
  if (!canStart()) remaining = 0
  schedule(Math.max(0, nextAt - performance.now()))
}
watch(() => [props.enabled, props.restoring], resume)
onMounted(() => {
  reduced.addEventListener('change', resume)
  document.addEventListener('visibilitychange', resume)
  resume()
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  disposed = true
  request?.abort()
  reduced.removeEventListener('change', resume)
  document.removeEventListener('visibilitychange', resume)
})
</script>
<template>
  <div class="drift" :class="{ paused }" :inert="!enabled">
    <component
      v-for="v in lines"
      :key="v.key"
      :is="v.link ? 'a' : 'button'"
      class="whisper"
      draggable="false"
      :style="{ animationDuration: v.seconds + 's', '--lane': v.lane }"
      :href="v.link || undefined"
      :target="v.link ? '_blank' : undefined"
      rel="noopener noreferrer"
      @click.stop="
        v.day ? emit('diary', v.day) : v.source === 'recommendation' && emit('inbox', v.category)
      "
      @animationend.self="lines = lines.filter((x) => x.key !== v.key)"
    >
      <template v-if="v.source === 'recommendation'">
        <b>{{ v.name }}</b>
        <span>在{{ v.label }}向你推荐了“</span>
        <span class="line">{{ v.line }}</span>
        <span>”</span>
      </template>
      <template v-else>
        <span class="face">
          {{ Array.from(v.name)[0] }}
          <img
            :src="v.avatar"
            draggable="false"
            alt=""
            referrerpolicy="no-referrer"
            @error="avatarError($event, v)"
          />
        </span>
        <b>{{ v.name }}</b>
        <span class="line">{{ v.line }}</span>
        <small>
          <component :is="v.day ? BookOpen : MessageCircle" :size="13" />
          {{ v.label }}
        </small>
      </template>
    </component>
  </div>
</template>
<style scoped>
.drift {
  position: fixed;
  inset: 0;
  overflow: clip;
  -webkit-user-select: none;
  user-select: none;
  pointer-events: none;
  /* Above the signature and pets inside the isolated home. Dialogs portal to body. */
  z-index: 70;
}
.whisper {
  position: absolute;
  top: calc(6% + var(--lane) * 42px);
  left: 0;
  display: flex;
  align-items: center;
  gap: 0;
  pointer-events: auto;
  padding: 7px 0;
  border: none;
  background: transparent;
  color: #172e47;
  text-shadow: none;
  font-weight: 600;
  font-size: 16px;
  animation: pass linear both;
  white-space: nowrap;
  max-width: min(86vw, 610px);
}
:global(.dark .drift .whisper) {
  --drift-author: hsl(var(--primary));
  color: #f6f8ff;
  --halo: #061121f5;
  text-shadow:
    0 0 2px var(--halo),
    0 0 5px var(--halo),
    0 1px 8px var(--halo);
}
.face {
  background: #91acbf47;
  display: grid;
  place-items: center;
  position: relative;
  border-radius: 50%;
  width: 21px;
  height: 21px;
  margin-right: 7px;
  overflow: hidden;
  flex: none;
}
.face img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.whisper b {
  font-size: 15px;
  flex: 0 0 auto;
  color: var(--drift-author, #176497);
  max-width: 7em;
  overflow: hidden;
  text-overflow: ellipsis;
}
.face + b {
  margin-right: 9px;
}
.line {
  overflow: hidden;
  text-overflow: ellipsis;
}
small {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  flex: none;
  opacity: 0.86;
  padding-left: 12px;
}
.drift[inert] .whisper {
  pointer-events: none;
}
.paused .whisper,
.drift:not([inert]) .whisper:hover,
.drift:not([inert]) .whisper:focus-visible {
  animation-play-state: paused;
}
.whisper:hover .line {
  text-decoration: underline;
  text-underline-offset: 4px;
}
.whisper:focus-visible {
  outline: 2px solid hsl(var(--primary) / 0.6);
}
@keyframes pass {
  from {
    transform: translateX(100vw);
  }
  to {
    transform: translateX(-100%);
  }
}
</style>
