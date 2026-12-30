<script setup lang="ts">
import { readDrift } from '@/lib/driftFeed'
import type { RecommendationCategory } from '@/api/recommendations'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpen, MessageCircle } from 'lucide-vue-next'
import {
  driftBatch,
  driftDelay,
  driftSpeeds,
  type DriftSlot,
  pickLine,
  preparePool,
  readHistory,
  remember,
  type Candidate,
} from '@/lib/drift'

const props = defineProps<{ enabled: boolean; allowOpening: boolean }>()
const emit = defineEmits<{ diary: [day: string]; inbox: [category?: RecommendationCategory] }>()
type Line = Candidate & { line: string }
let recent = readHistory()
const lines = ref<(Line & { key: number; lane: number; seconds: number })[]>([])
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let disposed = false
let request: AbortController | undefined
let pool: Candidate[] = [],
  key = 0,
  timer = 0,
  refreshAt = 0
let firstBatch = true
let slots: DriftSlot[] = []
let speeds: number[] = []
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
  // Expansion stops new batches without interrupting the opening batch.
  // Bound the wait for the first response, not the spacing of started lines.
  const opening =
    props.allowOpening && firstBatch && (slots.length > 0 || performance.now() < introDeadline)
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
  // Keep the 42px lanes between the 6% start and the home title (200px above center).
  const available = innerHeight * (0.5 - 0.06) - 200
  const laneCount = Math.max(1, Math.min(9, Math.floor(available / 42)))
  const lanes = Array.from({ length: laneCount }, (_, i) => i).filter(
    (n) => !lines.value.some((v) => v.lane === n),
  )
  if (!lanes.length) return schedule(2000)
  const now = Date.now()
  recent = readHistory(now, recent)
  if (!slots.length) {
    slots = driftBatch(firstBatch)
    speeds = driftSpeeds(slots.length)
  }
  const active = new Set(lines.value.map((v) => v.line))
  // Consume slots only at playback time, never reserving unseen lines in history.
  let entry: Line | undefined
  while (slots.length && !entry) {
    entry = pickLine(pool, recent, active, now, Math.random, slots.shift())
  }
  const delay = driftDelay(slots.length > 0)
  if (!slots.length) firstBatch = false
  nextAt = performance.now() + delay
  if (!entry) return schedule(delay)
  remember(recent, entry, now)
  const lane = lanes[Math.floor(Math.random() * lanes.length)]!
  const speed = speeds.pop()!
  lines.value.push({
    ...entry,
    lane,
    key: ++key,
    seconds: (innerWidth + Math.min(480, 190 + Array.from(entry.line).length * 15)) / speed,
  })
  schedule(delay)
}
function resume() {
  paused.value = document.hidden
  if (reduced.matches) lines.value = []
  if (!props.enabled && !firstBatch) slots = []
  schedule(Math.max(0, nextAt - performance.now()))
}
watch(() => [props.enabled, props.allowOpening], resume)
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
  <div class="drift" :class="{ paused }">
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
  /* Above home cards, below the expanded pet layer (46) and dialogs. */
  z-index: 45;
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
  --halo: rgb(255 255 255 / 84%);
  --mist: rgb(255 255 255 / 32%);
  --glass: rgb(255 255 255 / 62%);
  color: #172e47;
  text-shadow:
    -1px 0 2px var(--halo),
    1px 0 2px var(--halo),
    0 -1px 2px var(--halo),
    0 1px 2px var(--halo);
  font-weight: 600;
  font-size: 16px;
  animation: pass linear both;
  white-space: nowrap;
  max-width: min(86vw, 610px);
  isolation: isolate;
}
:global(.dark .drift .whisper) {
  --drift-author: hsl(var(--primary));
  --halo: rgb(5 15 34 / 95%);
  --mist: rgb(6 17 33 / 42%);
  --glass: rgb(12 25 45 / 68%);
  color: #f6f8ff;
}

/* Feather both axes without blurring the moving wallpaper or enlarging the hit area. */
.whisper::before,
.whisper::after {
  content: '';
  position: absolute;
  pointer-events: none;
  z-index: -1;
}
.whisper::before {
  inset: -7px -28px;
  background: linear-gradient(transparent, var(--mist) 38% 62%, transparent);
  mask-image: linear-gradient(to right, transparent, black 32px calc(100% - 32px), transparent);
}
.whisper::after {
  inset: 0 -12px;
  border-radius: 999px;
  background: var(--glass);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 24%), 0 3px 12px rgb(19 41 67 / 8%);
  opacity: 0;
  transition: opacity 180ms ease;
}
.whisper:is(:hover, :focus-visible)::after {
  opacity: 1;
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
.paused .whisper,
.whisper:hover,
.whisper:focus-visible {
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
