<script setup lang="ts">
import { useId } from 'vue'

defineProps<{ playing: boolean; lifted: boolean }>()
const id = useId()
const metal = `url(#${id}-metal)`
const barrel = `url(#${id}-barrel)`
const tube = 'M132 55 C124 65 115 73 111.8 84 S108.6 94 106.4 104'
</script>

<template>
  <svg class="tonearm" viewBox="0 0 140 128" aria-hidden="true">
    <defs>
      <linearGradient :id="id + '-metal'" x2="0.83" y2="1">
        <stop stop-color="#888784" />
        <stop offset=".2" stop-color="#fffdf5" />
        <stop offset=".47" stop-color="#b9b9b6" />
        <stop offset=".7" stop-color="#666667" />
        <stop offset=".93" stop-color="#dad7cd" />
      </linearGradient>
      <linearGradient :id="id + '-barrel'">
        <stop stop-color="#595a5c" />
        <stop offset=".17" stop-color="#c6c7c5" />
        <stop offset=".33" stop-color="#fffef5" />
        <stop offset=".57" stop-color="#d0d0cc" />
        <stop offset=".87" stop-color="#787978" />
        <stop offset="1" stop-color="#ecebe5" />
      </linearGradient>
      <radialGradient :id="id + '-cap'" cx=".32" cy=".25" r=".76">
        <stop stop-color="#fffef7" />
        <stop offset=".58" stop-color="#cfceca" />
        <stop offset="1" stop-color="#797974" />
      </radialGradient>
    </defs>

    <!-- Fixed bearing housing. The record and arm share a 112px reference frame. -->
    <g transform="translate(132 55)">
      <circle r="10.1" fill="#242426" stroke="#141416" stroke-width=".6" />
      <circle r="9.6" :fill="metal" />
      <circle r="8.45" fill="#353538" stroke="#19191a" stroke-width=".55" />
      <circle r="6.6" fill="#161618" stroke="#77736e" stroke-width=".42" />
      <g v-for="angle in [0, 120, 240]" :key="angle" :transform="'rotate(' + angle + ')'">
        <circle cy="-7.55" r=".68" :fill="metal" />
        <path d="M-.38 -7.55h.76" stroke="#343537" stroke-width=".28" />
      </g>
    </g>

    <g class="tonearm-moving" :class="{ playing: playing && !lifted, lifted }">
      <!-- Parallel strokes follow the bend of the polished tube. -->
      <g fill="none">
        <path :d="tube" stroke="#292a2d" stroke-width="4.9" />
        <path :d="tube" stroke="#828482" stroke-width="4.25" />
        <path :d="tube" transform="translate(-.45 -.28)" stroke="#deded6" stroke-width="3" />
        <path :d="tube" transform="translate(-.82 -.62)" stroke="#fffef7" stroke-width="1.22" />
        <path :d="tube" transform="translate(1.54 .72)" stroke="#f6f3ef" stroke-width=".42" />
      </g>
      <g transform="translate(132 55) rotate(40)">
        <rect x="-3.4" y="2" width="6.8" height="10" rx="1.1" fill="#252526" />
        <path d="M-3 4h6v6h-6z" :fill="barrel" />
        <path d="M-3 7h6m-6 1.4h6" stroke="#555455" stroke-width=".45" />
        <path d="M-2.8 11h5.6" stroke="#e3b072" stroke-width=".75" />
      </g>

      <!-- Headshell, finger lift, cartridge and stylus. -->
      <g transform="translate(106.4 104) rotate(12)">
        <rect x="-2.92" y="-5" width="5.84" height="7" rx=".7" fill="#202125" />
        <path d="M-2.7 -4h5.4v2h-5.4z" :fill="barrel" />
        <path d="M-2.8 -1h5.6" stroke="#e3b072" stroke-width=".65" />
        <path d="M0 13v2.7" stroke="#dbd8cd" stroke-width=".86" />
        <rect x="-3.2" y="8" width="6.4" height="6.5" rx=".8" fill="#17181b" />
        <path d="M-2.7 12h5.4v1.8h-5.4z" fill="#de783e" />
        <path
          d="M3 3.7h4.6l2.9 2.1v1.65L7 5.9H3z"
          :fill="metal"
          stroke="#333437"
          stroke-width=".4"
        />
        <path
          d="M-3 0h6l1.55 2.1v9.8h-9.1V2.1z"
          :fill="metal"
          stroke="#242427"
          stroke-width=".55"
        />
        <path d="M-3.55 2h7.1v9h-7.1z" fill="#2e2f32" />
        <g v-for="x in [-1.85, 1.85]" :key="x" :transform="'translate(' + x + ' 3.8)'">
          <circle r="1" :fill="metal" />
          <path d="M-.48 .3l.96 -.6" stroke="#232424" stroke-width=".42" />
        </g>
        <path
          d="M-2 6v3.4M0 6v3.4M2 6v3.4"
          stroke="#111215"
          stroke-width="1"
          stroke-linecap="round"
        />
        <path d="M-1.6 6.2v3M.4 6.2v3M2.4 6.2v3" stroke="#868685" stroke-width=".35" />
      </g>
    </g>

    <circle cx="132" cy="55" r="5.95" :fill="metal" stroke="#121317" stroke-width=".5" />
    <circle
      cx="132"
      cy="55"
      r="4.85"
      :fill="'url(#' + id + '-cap)'"
      stroke="#555558"
      stroke-width=".5"
    />
    <circle cx="132" cy="55" r="2.15" fill="#2d2d31" stroke="#e6dfcf" stroke-width=".46" />
    <circle cx="132" cy="55" r="1.27" :fill="metal" />
  </svg>
</template>

<style scoped>
.tonearm {
  position: absolute;
  z-index: 2;
  left: -3px;
  top: -5px;
  width: 140px;
  height: 128px;
  overflow: visible;
  pointer-events: none;
  filter: drop-shadow(1px 2px 1.6px rgb(0 0 0 / 0.44));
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
.tonearm-moving.lifted {
  transition-duration: 155ms;
}
@media (prefers-reduced-motion: reduce) {
  .tonearm-moving {
    transition: none;
  }
}
</style>
