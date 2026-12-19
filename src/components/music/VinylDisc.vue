<script setup lang="ts">
import { Music as MusicIcon } from 'lucide-vue-next'
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    track?: string
    direction: 1 | -1
    size?: number
    spinning?: boolean
    coverUrl?: string | null
  }>(),
  {
    size: 80,
    spinning: false,
    coverUrl: null,
  },
)
const emit = defineEmits<{ changing: [active: boolean] }>()
const rail = ref<HTMLElement>()
const snapshot = () => ({ track: props.track, cover: props.coverUrl })
const records = shallowRef([snapshot()])
const offset = ref(0)
let slide: Animation | undefined
let disposed = false

// The two records move on one rail. Keep only the latest pending selection
// when skipping rapidly, independently of playback and the cabinet flight.
async function syncRecord() {
  if (disposed || records.value.length > 1) return
  const current = records.value[0]!
  const next = snapshot()
  if (
    !current.track ||
    !next.track ||
    current.track === next.track ||
    !rail.value?.animate ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    records.value = [next]
    emit('changing', false)
    return
  }
  offset.value = 128 * props.direction
  records.value = [current, next]
  emit('changing', true)
  await nextTick()
  if (!rail.value || disposed) return
  slide = rail.value.animate(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(' + -offset.value + '%)' }],
    { delay: 140, duration: 340, easing: 'cubic-bezier(.42,0,.21,1)', fill: 'forwards' },
  )
  try {
    await slide.finished
  } catch {
    // A responsive layout change may remove the player during the slide.
  }
  if (disposed) return
  slide.cancel()
  slide = undefined
  records.value = [next]
  void syncRecord()
}
watch(() => [props.track, props.coverUrl], syncRecord)
onBeforeUnmount(() => {
  disposed = true
  slide?.cancel()
})
</script>

<template>
  <div class="vinyl-frame relative shrink-0" :style="{ width: `${size}px`, height: `${size}px` }">
    <div class="record-window" :class="{ exchanging: records.length > 1 }">
      <div ref="rail" class="record-rail">
        <div
          v-for="(record, i) in records"
          :key="record.track"
          class="record-copy"
          :style="{ left: (i ? offset : 0) + '%' }"
        >
          <div class="vinyl-disc absolute inset-[2px] overflow-hidden rounded-full">
            <div class="vinyl-grooves absolute inset-0 rounded-full" aria-hidden="true" />
            <div class="vinyl-rim absolute inset-[1px] rounded-full" aria-hidden="true" />

            <div
              class="vinyl-label absolute grid place-items-center overflow-hidden rounded-full"
              :style="{ animationPlayState: spinning ? 'running' : 'paused' }"
            >
              <div
                class="default-label absolute inset-0 grid place-items-center bg-primary dark:bg-[#b53a31]"
              >
                <div class="absolute inset-[13%] rounded-full border border-white/25" />
                <MusicIcon
                  class="relative text-primary-foreground dark:text-white"
                  :style="{ width: `${size * 0.16}px`, height: `${size * 0.16}px` }"
                />
              </div>
              <img
                v-if="record.cover"
                :key="record.cover"
                :src="record.cover"
                alt=""
                class="absolute inset-0 h-full w-full object-cover"
                draggable="false"
                @load="($event.target as HTMLImageElement).classList.add('loaded')"
                @error="($event.target as HTMLImageElement).hidden = true"
              />
            </div>
            <span class="vinyl-spindle absolute rounded-full" aria-hidden="true" />
          </div>
          <!-- 光源固定在页面空间中，不随唱片本体旋转。 -->
          <div
            class="vinyl-sheen pointer-events-none absolute inset-[2px] rounded-full"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vinyl-frame {
  filter: drop-shadow(0 5px 7px rgb(0 0 0 / 0.28));
}

.record-window {
  position: absolute;
  inset: 0 -10%;
  overflow: hidden;
}
.record-window.exchanging {
  mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
}
.vinyl-label:has(img.loaded) .default-label {
  display: none;
}
.record-rail {
  position: absolute;
  inset: 0 calc(100% / 12);
}
.record-copy {
  --pitch: var(--groove-pitch, 2.1px);
  position: absolute;
  inset: 0 auto 0 0;
  width: 100%;
}

.vinyl-disc {
  background: radial-gradient(
    circle closest-side,
    #09090b 58%,
    #18181b 64%,
    #0c0d10 78%,
    #16171b 96%,
    #060608 98%
  );
  box-shadow: inset 0 0 0 0.5px #55545c;
}

/* The cuts are circularly symmetric. Keep them stationary to avoid shimmer
   when the player is scaled, and rotate only the printed label. */
.vinyl-grooves {
  background:
    radial-gradient(
      circle closest-side,
      transparent 60%,
      #040406 60.6%,
      #222226 61.6%,
      #060608 62.3%,
      transparent 63.5% 69%,
      #030406 70%,
      #27272b 70.6%,
      transparent 71.2% 79%,
      #050507 79.6%,
      #25262a 80.2%,
      transparent 80.7% 86.5%,
      #050508 87.2%,
      #27272b 87.7%,
      transparent 88.2% 94.5%,
      #060609 95.3%,
      #29292c 95.8%,
      transparent 96.5%
    ),
    repeating-radial-gradient(
      circle closest-side,
      #0005 0,
      #0003 calc(var(--pitch) * 0.22),
      #ffffff14 calc(var(--pitch) * 0.55),
      #ffffff07 calc(var(--pitch) * 0.75),
      #0005 var(--pitch)
    );
  mask: radial-gradient(circle closest-side, transparent 59%, #000 60% 96%, transparent 97%);
}

.vinyl-sheen {
  z-index: 1;
  /* Keep the paired reflections off the label and vary their intensity with the cuts. */
  background: conic-gradient(
    from 307deg,
    #e0edff6b,
    #e2efff38 4deg,
    #b3cff813 12deg,
    #baccff05 25deg,
    transparent 35deg 64deg,
    #eee4da0b 84deg,
    #f2ebe71f 92deg,
    #e1e5f60e 98deg,
    transparent 120deg 151deg,
    #ffede221 170deg,
    #fff9e956 179deg,
    #f0edff2d 185deg,
    transparent 208deg 245deg,
    #c2d3ed22 275deg,
    transparent 305deg 329deg,
    #b4c7e927 345deg,
    #deeaff38 356deg,
    #e0edff6b
  );
  mask:
    radial-gradient(
      circle closest-side,
      transparent 59%,
      #0006 61%,
      #000 65% 94%,
      #0006 96%,
      transparent 98%
    ),
    repeating-radial-gradient(
      circle closest-side,
      #0006 0,
      #0007 calc(var(--pitch) * 0.23),
      #000 calc(var(--pitch) * 0.55),
      #0006 var(--pitch)
    );
  mask-composite: intersect;
}

.vinyl-rim {
  border: 0.55px solid rgb(255 255 255 / 0.15);
  box-shadow: inset 0 0 0 0.55px #000b;
}

.vinyl-label {
  inset: 20.5%;
  background: #141416;
  box-shadow:
    0 0 0 0.5px #000,
    0 0 0 1px #ffffff17;
  animation: vinyl-spin 8s linear infinite;
}

.vinyl-spindle {
  inset: calc(50% - 2.5px);
  background: radial-gradient(
    circle at 32% 24%,
    #fff,
    #e6e5de 24%,
    #abaea9 50%,
    #626163 70%,
    #f0eadf 87%
  );
  box-shadow:
    0 0 0 0.45px #343435,
    0 0 0 0.85px #e2ded982,
    0.6px 1px 1.2px #0009;
}

@media (prefers-reduced-motion: reduce) {
  .vinyl-label {
    animation: none;
  }
}

@keyframes vinyl-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
