<script setup lang="ts">
/**
 * WeatherBubble — 天气信息气泡组件，独立于 SpeechBubble。
 *
 * 包含 CSS 动画天气图标（太阳旋转、雨滴下落、雪花飘落、云朵漂浮等）、
 * 城市/天气描述/温度/明日预报 + 关怀语打字机效果。
 */
import { ref, watch, onBeforeUnmount } from 'vue'
import WeatherGlyph from './WeatherGlyph.vue'
import type { WeatherData } from '@/composables/useWeatherVisitor'

const props = withDefaults(
  defineProps<{
    visible?: boolean
    weatherData?: WeatherData | null
    placement?: 'left' | 'right'
    careText?: string
    /** 垂直偏移（px）：正=上移，负=下移。用 calc 而非 margin-top 避免双负号问题 */
    verticalOffset?: number
    /** 水平偏移（px）：气泡距离桌宠的水平间距，默认 8 */
    horizontalOffset?: number
  }>(),
  {
    visible: false,
    weatherData: null,
    placement: 'left',
    careText: '',
    verticalOffset: 14,
    horizontalOffset: 8,
  },
)

const emit = defineEmits<{ close: [] }>()

// ===== 打字机效果 =====
const displayedCareText = ref('')
const isTyping = ref(false)
let typeTimer: ReturnType<typeof setInterval> | null = null
let dismissTimer: ReturnType<typeof setTimeout> | null = null

function startTypewriter(text: string) {
  stopTypewriter()
  displayedCareText.value = ''
  isTyping.value = false
  if (!text) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    displayedCareText.value = text
    return
  }
  isTyping.value = true
  let i = 0
  typeTimer = setInterval(() => {
    displayedCareText.value = text.slice(0, i + 1)
    i++
    if (i >= text.length) {
      stopTypewriter()
      isTyping.value = false
    }
  }, 45)
}

function stopTypewriter() {
  if (typeTimer) { clearInterval(typeTimer); typeTimer = null }
}

function resetDismissTimer() {
  if (dismissTimer) clearTimeout(dismissTimer)
  dismissTimer = setTimeout(() => emit('close'), 14_000)
}

watch(() => props.visible, (v) => {
  if (v) {
    resetDismissTimer()
    startTypewriter(props.careText)
  } else {
    stopTypewriter()
    if (dismissTimer) { clearTimeout(dismissTimer); dismissTimer = null }
    displayedCareText.value = ''
  }
}, { immediate: true })

watch(() => props.careText, (text) => {
  if (props.visible) startTypewriter(text)
})

onBeforeUnmount(() => {
  stopTypewriter()
  if (dismissTimer) clearTimeout(dismissTimer)
})
</script>

<template>
  <Transition name="weather-pop">
    <div
      v-if="visible && weatherData"
      class="weather-bubble"
      :class="[`place-${placement}`, { detailed: weatherData.desc.length > 5 }]"
      :style="{
        top: `calc(-20% - ${verticalOffset}px)`,
        [placement === 'left' ? 'right' : 'left']: `calc(100% + ${horizontalOffset}px)`,
      }"
      @mousemove="resetDismissTimer"
    >
      <!-- 尾巴三角形 -->
      <div class="weather-tail" />

      <WeatherGlyph :icon="weatherData.icon" />

      <!-- 天气信息文字区 -->
      <div class="weather-info">
        <div class="weather-city">{{ weatherData.city }}</div>
        <div class="weather-main">
          <span class="weather-desc">{{ weatherData.desc }}</span>
          <span class="weather-temp">{{ weatherData.temp }}°C</span>
        </div>
        <div class="weather-tomorrow">
          明天：{{ weatherData.tomorrow.desc }} {{ weatherData.tomorrow.tempMin }}~{{ weatherData.tomorrow.tempMax }}°C
        </div>
        <!-- 关怀语 -->
        <div v-if="displayedCareText" class="weather-care">
          {{ displayedCareText }}<span v-if="isTyping" class="care-cursor">|</span>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/* ===== 容器 ===== */
.weather-bubble {
  position: absolute;
  z-index: 63;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 230px;
  width: 246px;
  max-width: 280px;
  padding: 14px 16px;
  background: var(--cloud-fill, #fff);
  border-radius: 18px;
  box-shadow: var(--cloud-shadow, 0 4px 24px rgba(0,0,0,0.12)), 0 1px 3px rgba(0,0,0,0.06);
  pointer-events: auto;
  cursor: default;
}

.weather-bubble.detailed { width: 280px; }

/* place-left：气泡在宠物左侧，尾巴在气泡右边指向右（宠物方向） */
/* 注：top/right/left 现在由 inline style 动态计算（verticalOffset + horizontalOffset），CSS 仅保留非定位样式 */
.place-left {
  right: auto; /* 由 inline style 设置 */
}
/* place-right：气泡在宠物右侧，尾巴在气泡左边指向左（宠物方向） */
.place-right {
  left: auto; /* 由 inline style 设置 */
}

.weather-tail {
  position: absolute;
  bottom: 14px;
  width: 0; height: 0;
  border: 8px solid transparent;
}
/* 气泡在左侧 → 尾巴在右边，指向右 */
.place-left .weather-tail {
  right: -14px;
  border-left-color: var(--cloud-fill, #fff);
  border-right: 0;
}
/* 气泡在右侧 → 尾巴在左边，指向左 */
.place-right .weather-tail {
  left: -14px;
  border-right-color: var(--cloud-fill, #fff);
  border-left: 0;
}

/* ===== 天气信息文字 ===== */
.weather-info {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.weather-city {
  font-size: 12px;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
  letter-spacing: 0.04em;
}

.weather-main {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0 8px;
}

.weather-desc {
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
}

.weather-temp {
  white-space: nowrap;
  font-size: 22px;
  font-weight: 800;
  color: hsl(var(--primary));
  letter-spacing: -0.02em;
}

.weather-tomorrow {
  font-size: 11px;
  color: hsl(var(--muted-foreground));
  opacity: 0.85;
}

.weather-care {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.55;
  text-wrap: pretty;
  color: color-mix(in srgb, hsl(var(--primary)) 68%, hsl(var(--foreground)));
  font-style: italic;
}

.care-cursor {
  animation: caret-blink 0.7s step-end infinite;
}
@keyframes caret-blink {
  0%, 100% { opacity: 1; }
  50%      { opacity: 0; }
}

/* ===== 进出场动画 ===== */
.weather-pop-enter-active {
  transition: opacity 0.25s ease-out, transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.weather-pop-leave-active {
  transition: opacity 0.2s ease-in, transform 0.2s ease-in;
}
.weather-pop-enter-from,
.weather-pop-leave-to {
  opacity: 0;
  transform: scale(0.6);
}

@media (prefers-reduced-motion: reduce) {
  .weather-pop-enter-active, .weather-pop-leave-active { transition: none; }
  .care-cursor { animation: none; }
}
</style>
