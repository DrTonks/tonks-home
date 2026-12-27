<script setup lang="ts">
import { onMounted, ref } from 'vue'

// Sagittarius, the Teapot. Project the prototype's eight stars into the gap
// between the cards, so text wrapping and browser controls never hide them.
const stars = [
  [329, 109, .85], [262, 99, 1.04], [248, 181, 1.34], [232, 19, 1],
  [154, 48, .8], [80, 100, 1.03], [112, 35, 1.2], [61, 60, .83],
]
const sky = ref<HTMLCanvasElement>()
onMounted(() => {
  const ctx = sky.value?.getContext('2d')
  if (!ctx) return
  ctx.scale(2, 2)
  let seed = 80
  function random() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 770; i++) {
    const x = random() * 390
    const y = i % 2 ? 535 - x * .38 + (random() + random() - 1) * 153 : random() * 844
    ctx.beginPath()
    ctx.arc(x, y, .22 + random() ** 3 * 1.05, 0, 2 * Math.PI)
    ctx.fillStyle = i % 8 ? '#fff' : '#ffd79b'
    ctx.globalAlpha = .25 + random() * .69
    ctx.fill()
  }
})
</script>

<template>
  <canvas aria-hidden="true" ref="sky" width="780" height="1688" />
  <svg aria-hidden="true" viewBox="0 0 390 202" fill="none">
    <defs>
      <radialGradient id="starlight">
        <stop stop-color="#fff3d4" stop-opacity=".66" />
        <stop offset="1" stop-color="#c7e8ff" stop-opacity="0" />
      </radialGradient>
    </defs>
    <path d="M262 99 154 48 80 100 248 181Z M262 99 232 19 154 48 M262 99 329 109 248 181 M154 48 112 35 61 60 80 100"
      stroke="#c4deff" stroke-opacity=".46" stroke-width=".9" />
    <g v-for="[x,y,size] in stars" :key="x" :transform="'translate('+x+' '+y+') scale('+size+')'">
      <circle r="16" fill="url(#starlight)" />
      <path d="M0 -8Q1 -1 6 0Q1 1 0 8Q-1 1 -6 0Q-1 -1 0 -8" fill="#ffefc6" />
      <circle r="2" fill="white" />
    </g>
  </svg>
</template>

<style scoped>
canvas { position: fixed; inset: 0; width: 100%; height: 100%; z-index: -1; pointer-events: none; }
@media (orientation: landscape) {
  canvas { inset: 50% auto auto 50%; width: 100vh; height: 100vw; transform: translate(-50%,-50%) rotate(90deg); }
}
svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
