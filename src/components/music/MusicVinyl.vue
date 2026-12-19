<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Library } from 'lucide-vue-next'
import { useMusicStore } from '@/stores/music'
import { Card } from '@/components/ui/card'
import VinylDisc from './VinylDisc.vue'
import MusicLibraryDialog from './MusicLibraryDialog.vue'

const emit = defineEmits<{ seek: [value: number] }>()
const slot = ref<HTMLElement>()
const dock = ref<HTMLElement>()
const discSize = 112
let observer: ResizeObserver | undefined
let flight: Animation | undefined
const returning = ref(false)
function transformBetween(base: DOMRect, target: DOMRect) {
  const x = target.x + target.width / 2 - base.x - base.width / 2
  const y = target.y + target.height / 2 - base.y - base.height / 2
  return `translate(${x}px, ${y}px) scale(${target.width / base.width})`
}

async function movePlayer(target: HTMLElement | null) {
  if (dock.value === (target ?? undefined)) return
  const origin = slot.value?.getBoundingClientRect()
  observer?.disconnect()
  // Scale the disc and tonearm around the record centre as a single unit.
  dock.value = target ?? undefined
  flight?.cancel()
  if (!target) return
  await nextTick()
  if (dock.value !== target || !target.isConnected) return
  const resize = (width: number) => {
    if (width > 0) target.style.setProperty('--record-scale', String(width / discSize))
  }
  resize(target.clientWidth)
  observer = new ResizeObserver(([entry]) => {
    if (entry && dock.value === target) resize(entry.contentRect.width)
  })
  observer.observe(target)
  if (!origin?.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const player = target.querySelector<HTMLElement>('.player-flight')
  if (!player) return
  const end = player.getBoundingClientRect()
  if (!end.width) return
  flight = player.animate(
    [{ transform: transformBetween(end, origin) }, { transform: 'none' }],
    { duration: 540, easing: 'cubic-bezier(.25,.8,.18,1)' },
  )
}

async function changeLibrary(open: boolean) {
  if (returning.value) return
  const player = dock.value?.querySelector<HTMLElement>('.player-flight')
  const home = slot.value?.getBoundingClientRect()
  if (open || !player || !home?.width || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    showLibrary.value = open
    return
  }

  // Sample the current pose before cancelling an interrupted opening flight.
  const current = player.getBoundingClientRect()
  flight?.cancel()
  const base = player.getBoundingClientRect()
  if (!base.width || !current.width) {
    showLibrary.value = false
    return
  }
  returning.value = true
  const duration = 380
  // Reverse only the delayed cabinet fades, leaving the record rotation running.
  for (const animation of player.closest('.record-room')?.getAnimations({ subtree: true }) ?? []) {
    if (animation instanceof CSSAnimation && /^(record-surface|reveal-)/.test(animation.animationName)) {
      animation.playbackRate = -2.8
      animation.play()
    }
  }
  flight = player.animate(
    [{ transform: transformBetween(base, current) }, { transform: transformBetween(base, home) }],
    { duration, easing: 'cubic-bezier(.42,0,.18,1)', fill: 'forwards' },
  )
  try {
    await flight.finished
  } catch {
    // The component can be unmounted at the compact breakpoint.
  } finally {
    showLibrary.value = false
    returning.value = false
  }
}
onBeforeUnmount(() => {
  observer?.disconnect()
  flight?.cancel()
})
const store = useMusicStore()
const showLibrary = ref(false)
const discSpinning = ref(false)
const changingRecord = ref(false)
let spinDelayTimer: ReturnType<typeof setTimeout> | null = null

const coverUrl = computed(() =>
  store.currentSong?.hasCover
    ? `${store.getCoverUrl(store.currentSong.filename)}?v=${store.currentSong.coverVersion || 0}`
    : null,
)

watch(
  () => store.isPlaying,
  (playing) => {
    if (spinDelayTimer) {
      clearTimeout(spinDelayTimer)
      spinDelayTimer = null
    }
    if (!playing) {
      discSpinning.value = false
      return
    }
    spinDelayTimer = setTimeout(() => {
      discSpinning.value = true
      spinDelayTimer = null
    }, 600)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (spinDelayTimer) clearTimeout(spinDelayTimer)
})
</script>

<template>
  <Card
    class="interactive-card-outline vinyl-card flex w-[clamp(156px,12vw,180px)] cursor-pointer flex-col items-center justify-center overflow-visible p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    role="button"
    tabindex="0"
    aria-haspopup="dialog"
    :aria-expanded="showLibrary"
    aria-label="打开曲库"
    @click="showLibrary = true"
    @keydown.enter.prevent="showLibrary = true"
    @keydown.space.prevent="showLibrary = true"
  >
    <div class="vinyl-player relative h-[128px] w-[140px] cursor-pointer rounded-xl">
      <div ref="slot" class="absolute left-0 top-2 h-28 w-28"></div>
      <Teleport v-if="slot" :to="dock || slot">
        <div class="player-flight">
          <div class="shared-player">
            <VinylDisc
              class="shared-record"
              :size="discSize"
              :spinning="discSpinning"
              :cover-url="coverUrl"
              :track="store.currentSong?.filename"
              :direction="store.slideDirection"
              @changing="changingRecord = $event"
            />
            <svg class="tonearm" viewBox="0 0 140 128" aria-hidden="true">
              <circle cx="132" cy="55" r="9" class="tonearm-base" />
              <circle cx="132" cy="55" r="4.5" class="tonearm-pivot" />
              <g :class="['tonearm-moving', { playing: store.isPlaying && !changingRecord, lifted: changingRecord }]">
                <path
                  d="M 130 59 C 124 66, 116 74, 112 83 C 109 91, 108 99, 106 108"
                  class="tonearm-shadow"
                />
                <path
                  d="M 130 59 C 124 66, 116 74, 112 83 C 109 91, 108 99, 106 108"
                  class="tonearm-arm"
                />
                <path d="M 102 104 L 111 106 L 109 119 L 99 117 Z" class="tonearm-head" />
              </g>
            </svg>
          </div>
        </div>
      </Teleport>
      <span
        class="card-action-hint card-action-hint--floating vinyl-action-hint"
        aria-hidden="true"
      >
        <Library class="h-3 w-3" />
        打开曲库
      </span>
    </div>

    <MusicLibraryDialog
      :open="showLibrary"
      :returning="returning"
      @update:open="changeLibrary"
      @dock="movePlayer"
      @seek="emit('seek', $event)"
    />
  </Card>
</template>

<style scoped>
.shared-player {
  position: relative;
  width: max-content;
  transform: scale(var(--record-scale, 1));
}
.player-flight {
  display: grid;
  place-items: center;
  grid-template-columns: minmax(0,1fr);
  grid-template-rows: minmax(0,1fr);
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.vinyl-player {
  isolation: isolate;
}

.vinyl-card,
.vinyl-card * {
  cursor: pointer;
}

.vinyl-action-hint {
  right: -5px;
}

.tonearm {
  position: absolute;
  z-index: 2;
  left: -3px;
  /* The disc starts 8px below the top edge of the original player. */
  top: -5px;
  width: 140px;
  height: 128px;
  overflow: visible;
  pointer-events: none;
  filter: drop-shadow(1px 2px 2px rgb(0 0 0 / 0.28));
}

.tonearm-base {
  fill: hsl(var(--muted));
  stroke: rgb(80 80 86 / 0.38);
  stroke-width: 1.5;
}

.tonearm-pivot {
  fill: #f7f6f2;
  stroke: #d6d3cf;
  stroke-width: 2.5;
}

.tonearm-moving {
  transform-box: view-box;
  transform-origin: 132px 55px;
  transform: rotate(-4deg);
  transition: transform 900ms cubic-bezier(0.22, 1, 0.36, 1);
}

.tonearm-moving.playing {
  transform: rotate(25deg);
}

.tonearm-shadow,
.tonearm-arm {
  fill: none;
  stroke-linecap: round;
}

.tonearm-moving.lifted {
  transition-duration: 155ms;
}

.tonearm-shadow {
  stroke: rgb(0 0 0 / 0.18);
  stroke-width: 7;
}

.tonearm-arm {
  stroke: #f7f6f2;
  stroke-width: 5;
}

.tonearm-head {
  fill: #f4f2ee;
  stroke: #d1ceca;
  stroke-width: 1;
}

@media (prefers-reduced-motion: reduce) {
  .tonearm-moving {
    transition: none;
  }
}
</style>
