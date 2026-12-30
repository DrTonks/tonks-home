<script setup lang="ts">
import { computed } from 'vue'
import { CircleHelp, Haze, Snowflake, ThermometerSnowflake, ThermometerSun, Tornado, Wind } from 'lucide-vue-next'
import type { WeatherIcon } from '@/data/weatherConditions'

const props = defineProps<{ icon: WeatherIcon }>()
const symbols: Partial<Record<WeatherIcon, typeof Wind>> = {
  unknown: CircleHelp, hot: ThermometerSun, cold: ThermometerSnowflake,
  haze: Haze, wind: Wind, 'strong-wind': Wind, tornado: Tornado,
}
const symbol = computed(() => symbols[props.icon])
const night = computed(() => props.icon.endsWith('night'))
const clear = computed(() => props.icon === 'sunny' || props.icon === 'clear-night')
const partly = computed(() => props.icon.startsWith('partly-'))
const mostly = computed(() => props.icon.startsWith('mostly-'))
const lightning = computed(() => props.icon === 'thunder' || props.icon === 'hail')
const rainCounts: Partial<Record<WeatherIcon, number>> = {
  shower: 3, rain: 4, 'heavy-rain': 5, rainstorm: 6, thunder: 4, 'freezing-rain': 2, sleet: 2,
}
const rain = computed(() => rainCounts[props.icon])
const snowCounts: Partial<Record<WeatherIcon, number>> = {
  'snow-shower': 3, snow: 4, 'heavy-snow': 5, blizzard: 6,
}
const snow = computed(() => snowCounts[props.icon] ?? (props.icon === 'hail' ? 4 : 0))
const cloudTransform = computed(() => {
  if (partly.value) return 'translate(11 15) scale(.8)'
  if (mostly.value || props.icon === 'overcast') return 'translate(0 11)'
  if (props.icon === 'cloudy') return 'translate(1 6)'
  if (props.icon === 'shower') return 'translate(10 7) scale(.8)'
  return 'translate(1 -2)'
})
const cloud = 'M14 32a9 9 0 0 1-1-18 12 12 0 0 1 23 3 7.5 7.5 0 1 1 1 15Z'
</script>

<template>
  <div class="weather-icon" :class="`weather-icon--${icon}`" aria-hidden="true">
    <component v-if="symbol" :is="symbol" :size="39" :stroke-width="icon === 'strong-wind' ? 2.7 : 1.8" />
    <svg v-else viewBox="0 0 52 52" stroke-linecap="round" fill="currentColor">
      <g v-if="icon === 'cyclone'" class="spin">
        <path fill-rule="evenodd" d="M9 29Q8 9 38 3L27 11C48 13 53 41 14 49L25 41Q10 39 9 29M19 26a7 7 0 1 0 14 0 7 7 0 1 0-14 0"/>
      </g>
      <g v-else-if="icon === 'dust' || icon === 'sandstorm'" class="drift">
        <path d="M6 22H32a6 6 0 1 0-5-9M11 30H36a5 5 0 1 1-4 8" fill="none" stroke="currentColor" stroke-width="3"/>
        <path v-if="icon === 'sandstorm'" d="M4 37h18M5 16h12M34 25h12" stroke="currentColor" stroke-width="3"/>
        <circle cx="9" cy="10" r="2"/><circle cx="21" cy="42" r="2.5"/><circle cx="41" cy="17" r="2"/>
        <circle cx="5" cy="28" r="1.5"/><circle cx="12" cy="42" r="1.5"/>
      </g>
      <template v-else>
        <g v-if="clear || partly || mostly || icon === 'shower'" :transform="clear ? '' : 'translate(1 1) scale(.68)'">
          <g v-if="night" class="moon">
            <path d="M26 6A20 20 0 1 0 46 31A18 18 0 0 1 26 6"/>
            <path class="pulse" d="M37 6l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>
          </g>
          <g v-else class="sun spin">
            <circle cx="26" cy="26" r="10"/>
            <path v-for="i in 8" :key="i" d="M26 5v6" stroke="currentColor" stroke-width="3" :transform="`rotate(${i * 45} 26 26)`"/>
          </g>
        </g>
        <g v-if="!clear" class="float">
          <path v-if="icon === 'overcast' || mostly" :d="cloud" opacity=".55" transform="translate(7 4) scale(.9)"/>
          <path :d="cloud" :transform="cloudTransform"/>
        </g>
        <g v-if="icon === 'fog'" stroke="currentColor" stroke-width="3" class="drift">
          <path d="M9 36h34M15 42h22"/>
        </g>
        <g v-if="rain" class="drops">
          <path v-for="i in rain" :key="i" :d="`M${(icon === 'sleet' || icon === 'freezing-rain' ? 3 + i * 9 : 9 + (i - .5) * 36 / rain)} 33l-3 8`"
            stroke="currentColor" :style="{ animationDelay: `-${i * .27}s` }"/>
        </g>
        <g v-if="snow" class="flakes">
          <circle v-for="i in snow" :key="i" :cx="7 + (i - .5) * 38 / snow" :cy="36 + i % 2 * 5"
            :r="icon === 'hail' ? 3 : 2.2" :style="{ animationDelay: `-${i * .38}s` }"/>
        </g>
        <Snowflake v-if="icon === 'sleet'" x="24" y="30" width="19" height="19" class="ice"/>
        <path v-if="icon === 'freezing-rain'" d="M29 32h14l-7 16Z" class="ice"/>
        <path v-if="lightning" class="bolt pulse" d="M26 21h10l-8 11h7L19 50l5-14h-7Z"/>
      </template>
    </svg>
  </div>
</template>

<style scoped>
.weather-icon {
  flex: 0 0 52px;
  height: 52px;
  display: grid;
  place-items: center;
  color: color-mix(in srgb, hsl(var(--foreground)) 57%, var(--cloud-fill, white));
}
.weather-icon > svg:not(.lucide) { width: 52px; height: 52px; }
.sun, .bolt { color: #f5ae23; }
.moon { color: #a190dd; }
.weather-icon--hot, .weather-icon--cyclone, .weather-icon--tornado { color: #e46546; }
.weather-icon--dust, .weather-icon--haze { color: #c49b54; }
.weather-icon--sandstorm { color: #d28138; }
.weather-icon--cold, .ice, .flakes { color: #66bce0; }
.weather-icon--wind { color: #4eb3aa; }
.weather-icon--strong-wind, .weather-icon--blizzard { color: #548ab5; }
.weather-icon--overcast, .weather-icon--rainstorm, .weather-icon--thunder, .weather-icon--hail { color: #7585a3; }
.drops { color: #459fe2; stroke-width: 2.8; }
.weather-icon--heavy-rain .drops, .weather-icon--rainstorm .drops { color: #4087ed; stroke-width: 3; }
@media (prefers-reduced-motion: no-preference) {
  .float { animation: float 4s ease-in-out infinite; }
  .drift, .weather-icon--wind svg, .weather-icon--strong-wind svg, .weather-icon--tornado svg { animation: drift 2.6s ease-in-out infinite; }
  .weather-icon--strong-wind svg, .weather-icon--sandstorm .drift { animation-duration: 1.3s; }
  .pulse { animation: pulse 2s ease-in-out infinite; }
  .spin { transform-origin: 26px 26px; animation: spin 18s linear infinite; }
  .weather-icon--cyclone .spin { animation-duration: 6s; }
  .drops path, .flakes circle { animation: fall 1s linear infinite; }
  .flakes circle { animation-duration: 2.4s; }
  .weather-icon--rainstorm .drops path, .weather-icon--hail .flakes circle { animation-duration: .7s; }
  .weather-icon--blizzard .flakes circle { animation: blow 1.3s linear infinite; }
}
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes float { 50% { transform: translate(2px, -1.5px); } }
@keyframes drift { 50% { transform: translateX(3px); } }
@keyframes pulse { 50% { opacity: .58; } }
@keyframes fall {
  from { transform: translateY(-3px); opacity: .5; }
  40% { opacity: 1; }
  to { transform: translateY(7px); opacity: .3; }
}
@keyframes blow {
  from { transform: translate(6px, -3px); opacity: .5; }
  40% { opacity: 1; }
  to { transform: translate(-6px, 7px); opacity: .3; }
}
</style>
