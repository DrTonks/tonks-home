<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDocumentVisibility, useMediaQuery } from '@vueuse/core'
import type { Pose } from './phone/usePhone'
import type { Framing, loadPortrait } from './priestessPortrait'

const props = defineProps<{ view: Framing; face: Pose; level: number; vocal?: () => number; paused?: boolean }>()
const emit = defineEmits<{ ready: []; failed: [] }>()
const canvas = ref<HTMLCanvasElement>()
const visible = useDocumentVisibility()
const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
const controller = new AbortController()
let actor: Awaited<ReturnType<typeof loadPortrait>> | undefined
let resize: ResizeObserver | undefined
let rendered = false
let frame = 0, last = 0, next = 0, timeout = 0

function stop() {
  cancelAnimationFrame(frame)
  clearTimeout(timeout)
  resize?.disconnect()
  controller.abort()
  actor?.dispose()
  actor = undefined
}
function fail() {
  if (controller.signal.aborted) return
  stop()
  emit('failed')
}
function paint(now: number) {
  if (!actor || props.paused || visible.value !== 'visible') return
  if (!reduce.value) frame = requestAnimationFrame(paint)
  if (now < next - .5) return
  const dt = last ? Math.min(.1, (now - last) / 1000) : 0
  last = now
  next = Math.max(now, next + 1000 / 30)
  try {
    if (actor.draw(props.view, props.face, reduce.value ? undefined : (props.vocal?.() ?? props.level), dt) && !rendered) {
      rendered = true
      clearTimeout(timeout)
      emit('ready')
    }
  } catch {
    fail()
  }
}
function restart() {
  cancelAnimationFrame(frame)
  last = next = 0
  if (actor && visible.value === 'visible') frame = requestAnimationFrame(paint)
}
watch([visible, reduce, () => props.paused, () => props.view], restart)
watch(() => props.face, () => { if (reduce.value) restart() })
onMounted(async () => {
  const el = canvas.value!
  const { signal } = controller
  el.addEventListener('webglcontextlost', fail, { signal })
  timeout = window.setTimeout(fail, 15_000)
  try {
    const { loadPortrait } = await import('./priestessPortrait')
    if (signal.aborted) return
    actor = await loadPortrait(el, signal)
    if (signal.aborted) return stop()
    resize = new ResizeObserver(restart)
    resize.observe(el)
    restart()
  } catch {
    fail()
  }
})
onBeforeUnmount(stop)
</script>

<template>
  <canvas ref="canvas" class="priestess-canvas" aria-hidden="true" />
</template>

<style scoped>
.priestess-canvas { width: 100%; height: 100%; display: block; pointer-events: none }
</style>
