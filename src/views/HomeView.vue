<script setup lang="ts">
import { ref, computed, defineAsyncComponent, onMounted, onBeforeUnmount, watch } from 'vue'
import { useClickHalo } from '@/useClickHalo'
import publicProfile from '@/config/public-profile.json'
import { useRouter } from 'vue-router'
import AvatarCore from '@/components/layout/AvatarCore.vue'
import { loadWelcomeDialog, resolveWelcome, shouldShowWelcome } from '@/lib/welcomePolicy'
import { restoresHome } from '@/lib/driftFeed'
import ThemeToggle from '@/components/layout/ThemeToggle.vue'
import MobileHome from '@/components/mobile/MobileHome.vue'
import { mobileLayout } from '@/lib/mobileLayout'
import { recordHomeVisit } from '@/lib/homeVisit'
import CRTShutdown from '@/components/layout/CRTShutdown.vue'
import { Dialog } from '@/components/ui/dialog'
// Mount the dialog surfaces on the first click, even while their contents download.
import BlogCommunityDialog from '@/components/blog/BlogCommunityDialog.vue'
import DiaryWindow from '@/components/calendar/DiaryWindow.vue'
import { AdminAuth } from '@/components/auth'
import type { RecommendationCategory } from '@/api/recommendations'
import type { DiaryPage } from '@/api/diary'
import { useMusicStore } from '@/stores/music'
import { useThemeStore } from '@/stores/theme'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import MusicControls from '@/components/music/MusicControls.vue'
import AudioVisualizer from '@/components/music/AudioVisualizer.vue'
import {
  BACKGROUND_IMAGE_COUNT,
  LIGHT_BG_PATHS,
  DARK_BG_PATHS,
  getDeferredBackgroundPaths,
  getInitialBackgroundPaths,
} from '@/config/backgroundImages'
import { nextWallpaper, preloadWallpaper, wallpaper } from '@/config/wallpaper'

const CalendarMonth = defineAsyncComponent(() => import('@/components/calendar/CalendarMonth.vue'))
const TodayCard = defineAsyncComponent(() => import('@/components/calendar/TodayCard.vue'))
const UpcomingHolidays = defineAsyncComponent(() => import('@/components/calendar/UpcomingHolidays.vue'))
const TodoList = defineAsyncComponent(() => import('@/components/calendar/TodoList.vue'))
const DeviceStatus = defineAsyncComponent(() => import('@/components/device/DeviceStatus.vue'))
const BlogUpdates = defineAsyncComponent(() => import('@/components/blog/BlogUpdates.vue'))
const BackgroundLayer = defineAsyncComponent(() => import('@/components/layout/BackgroundLayer.vue'))
const GestureToggle = defineAsyncComponent(() => import('@/components/gesture/GestureToggle.vue'))
const MusicVinyl = defineAsyncComponent(() => import('@/components/music/MusicVinyl.vue'))
const PetSwitcher = defineAsyncComponent(() => import('@/components/layout/PetSwitcher.vue'))

const HeatmapPanel = defineAsyncComponent(() => import('@/components/heatmap').then(m => m.HeatmapPanel))
const LanguagePanel = defineAsyncComponent(() => import('@/components/heatmap').then(m => m.LanguagePanel))
const HomeDrift = defineAsyncComponent(() => import('@/components/layout/HomeDrift.vue'))
const player = ref<{ seekSeconds: (v: number) => void }>()
const selectedDay = ref('')
function openDriftDiary(day: string) {
  selectedDay.value = day
  changeDiaryOpen(true)
}
const desktopStatus = ref<{ openInbox: (category?: RecommendationCategory) => void }>()
const deferredInbox = ref<{ category?: RecommendationCategory }>()
function openDriftInbox(category?: RecommendationCategory) {
  if (isCollapsing.value || rageShutdown.value) return
  if (!isExpanded.value) toggle(true)
  if (desktopStatus.value) desktopStatus.value.openInbox(category)
  else deferredInbox.value = { category }
}
watch(desktopStatus, status => {
  if (status && deferredInbox.value && isExpanded.value && !isCollapsing.value) {
    status.openInbox(deferredInbox.value.category)
  }
  deferredInbox.value = undefined
})
const diaryOpen = ref(false)
const diaryClosing = ref(false)
const desktopAvatar = ref<HTMLElement>()
const diaryNotebook = ref<{ canClose: () => boolean; reading: DiaryPage | null }>()
function changeDiaryOpen(value: boolean) {
  if (!value && diaryNotebook.value?.canClose() === false) return
  // Keep Reka's content mounted until its exit animation releases focus.
  diaryClosing.value = !value && !!diaryNotebook.value
  diaryOpen.value = value
}

function restoreDiaryFocus(event: Event) {
  selectedDay.value = ''
  diaryClosing.value = false
  // The mobile diary trigger can disappear on rotation into the collapsed desktop layout.
  if (isMobile.value || (isExpanded.value && !isCollapsing.value)) return
  const button = desktopAvatar.value?.querySelector('button')
  if (button) {
    event.preventDefault()
    button.focus({ preventScroll: true })
  }
}

// --- 移动端 ---
const phoneMedia = window.matchMedia(mobileLayout)
const isMobile = ref(phoneMedia.matches)
const isCompact = ref(window.matchMedia('(max-width: 1200px)').matches) // 小屏/平板紧凑缩放
function detectMobile() {
  isMobile.value = phoneMedia.matches
  isCompact.value = window.matchMedia('(max-width: 1200px)').matches
  syncCarousel()
}

// --- 展开/收起状态 ---
const isExpanded = ref(false)
const backgroundLayerRef = ref<InstanceType<typeof BackgroundLayer> | null>(null)

// --- 音乐状态（驱动 MagicRings 参数） ---
const router = useRouter()
const musicStore = useMusicStore()
const theme = useThemeStore()
const showCRT = ref(false)
const communityDeepLink = ref(false)
// Keep an open conversation (including unsent text) across layout changes.
const communityOpen = ref(false)
const communityMounted = ref(false)
function openCommunity() {
  communityDeepLink.value = false
  communityMounted.value = true
  communityOpen.value = true
}
watch([isMobile, communityDeepLink], ([mobile, pending]) => {
  if (mobile && pending) openCommunity()
})

function onPetRage() {
  showCRT.value = true
  setTimeout(() => {
    router.push('/404')
  }, 900)
}

// 桌宠实例：中指手势激怒时调用其 provoke（进 threat 约 1 秒后暴怒）
// 因为使用了 PetSwitcher 包装，类型改为 PetSwitcher
const petRef = ref<InstanceType<typeof PetSwitcher> | null>(null)
function onMiddleFinger() {
  petRef.value?.provoke()
}

// 竖食指横扫 → 以当前桌宠中心为起点，圆形扩散切换主题
function onSwipe() {
  const c = petRef.value?.getPetCenter?.() ?? { x: window.innerWidth / 2, y: 80 }
  theme.toggle(c.x, c.y)
}

// 睁眼动画（仅亮色）
const showEye = ref(false)
const eyeSrc = ref('/assets/eyes/e1.png')
const eyeSharp = ref(false)
let eyeTimers: ReturnType<typeof setTimeout>[] = []
function clearEyeTimers() {
  eyeTimers.forEach(clearTimeout)
  eyeTimers = []
  eyeSharp.value = false
}
function clearRageEffects() {
  clearEyeTimers()
  showEye.value = false
  rageShutdown.value = false
  eyeSharp.value = false
}
function onRageStart() {
  // === CRT 依次关机清场（亮暗通用）===
  clearEyeTimers()
  eyeTimers.push(setTimeout(() => (rageShutdown.value = true), 700))

  // === 睁眼动画（仅亮色主题）===
  if (theme.isDark) return
  // 立即预加载后续帧（趁延迟窗口拉取大图，避免切帧卡顿）
  ;['e2', 'e3', 'e4'].forEach((n) => {
    const img = new Image()
    img.src = `/assets/eyes/${n}.png`
  })
  // 眼睛变清晰
  eyeTimers.push(setTimeout(() => (eyeSharp.value = true), 2300))
  // 头像先消失 0.3s；延迟后开始睁眼
  eyeTimers.push(
    setTimeout(() => {
      eyeSrc.value = '/assets/eyes/e1.png'
      showEye.value = true
      eyeTimers.push(
        setTimeout(() => (eyeSrc.value = '/assets/eyes/e2.png'), 550),
        setTimeout(() => (eyeSrc.value = '/assets/eyes/e3.png'), 570),
        setTimeout(() => (eyeSrc.value = '/assets/eyes/e4.png'), 600),
        setTimeout(() => (showEye.value = false), 2000),
      )
    }, 1800),
  )
}

const ringsOpacity = computed(() => !isMobile.value && isExpanded.value && !rageShutdown.value ? 0.5 : 0)

// 魔法环参数 — 有实际音频信号才变化（与桌宠唱歌、音频可视化共用 hasSignal）
const { hasSignal, startSignalCheck, stopSignalCheck } = useAudioAnalyzer()
const ringsSpeed = ref(0.7)
const ringsBaseRadius = ref(0.18)
const isAnimating = ref(false)
let ringsTargetSpeed = 0.7
let ringsTargetRadius = 0.18
let ringsSmoothId: number | null = null

function setRingsTarget(active: boolean) {
  ringsTargetSpeed = active ? 1 : 0.7
  ringsTargetRadius = active ? 0.35 : 0.18
  if (!ringsSmoothId) {
    ringsSmoothId = requestAnimationFrame(function tick() {
      ringsSpeed.value += (ringsTargetSpeed - ringsSpeed.value) * 0.05
      ringsBaseRadius.value += (ringsTargetRadius - ringsBaseRadius.value) * 0.05
      if (Math.abs(ringsTargetSpeed - ringsSpeed.value) > 0.001 || Math.abs(ringsTargetRadius - ringsBaseRadius.value) > 0.001) {
        ringsSmoothId = requestAnimationFrame(tick)
      } else {
        ringsSmoothId = null
      }
    })
  }
}

watch(isMobile, mobile => { musicStore.stageEnabled = !mobile }, { immediate: true })
watch(() => musicStore.isPlaying && !isMobile.value, (playing) => {
  if (playing) startSignalCheck()
  else { stopSignalCheck(); setRingsTarget(false) }
}, { flush: 'post' })

watch(hasSignal, (active) => {
  if (musicStore.isPlaying) setRingsTarget(active)
})

const EXPAND_TOTAL = 1400 + 720 + 800
const COLLAPSE_TOTAL = 700
const isCollapsing = ref(false)
const welcomeReady = ref(!shouldShowWelcome())
const welcomeRequired = ref(false)
// The tour can reveal the existing cards without opening the site, mounting
// another pet, activating the controls or saving a new home_expanded value.
const tourPreview = ref(false)
const cardsVisible = computed(() => (isExpanded.value || tourPreview.value) && !rageShutdown.value)
// Bound only the wait for the desktop dialog to mount. Skipping this visit
// unmounts the async wrapper, so a late import cannot interrupt the visitor.
let welcomeTimer = 0
function cancelWelcomeTimeout() {
  clearTimeout(welcomeTimer)
}
function releaseHome() {
  tourPreview.value = false
  cancelWelcomeTimeout()
  welcomeReady.value = true
}
if (!welcomeReady.value) {
  welcomeTimer = window.setTimeout(releaseHome, 5000)
  void resolveWelcome().then(show => {
    if (show) welcomeRequired.value = true
    else releaseHome()
  })
}
const WelcomeDialog = defineAsyncComponent({
  loader: loadWelcomeDialog,
  onError(_error, _retry, fail) {
    releaseHome()
    fail()
  },
})
const awaitingExpansion = ref(false)
let expandTimer = 0
function scheduleRestore() {
  clearTimeout(expandTimer)
  if (!welcomeReady.value || !awaitingExpansion.value || document.hidden) return
  expandTimer = window.setTimeout(() => {
    if (!isMobile.value && !isExpanded.value) toggle(true)
    awaitingExpansion.value = false
  }, communityDeepLink.value ? 320 : 1500)
}
watch(welcomeReady, scheduleRestore)
function saveExpansion(expanded: boolean) {
  try { localStorage.setItem('home_expanded', expanded ? '1' : '0') } catch { /* Storage is optional. */ }
}
const rageShutdown = ref(false) // CRT 依次关机清场：各卡片用关机特效依次消失

function toggle(fromAvatar = false) {
  if (isAnimating.value || (!isMobile.value && !welcomeReady.value)) return
  awaitingExpansion.value = false
  clearTimeout(expandTimer)
  isAnimating.value = true

  if (isExpanded.value) {
    isCollapsing.value = true
    setTimeout(() => {
      // Unmounting the pet cancels its rage animation and therefore its completion event.
      if (!showCRT.value) clearRageEffects()
      isExpanded.value = false
      isCollapsing.value = false
      isAnimating.value = false
    }, COLLAPSE_TOTAL)
    saveExpansion(false)
  } else {
    if (fromAvatar) backgroundLayerRef.value?.triggerCenterRipple()
    isExpanded.value = true
    saveExpansion(true)
    setTimeout(() => {
      isAnimating.value = false
    }, EXPAND_TOTAL)
  }
}

const avatarSpinClass = computed(() => {
  if (!isAnimating.value || isCollapsing.value) return ''
  return 'spin-forward'
})

// 收起动画：各区域朝中心方向移动（5 个独立 keyframe）
function regionCollapseClass(idx: number): string {
  if (!isCollapsing.value) return ''
  return `collapse-${idx}`
}

function onResize() {
  detectMobile()
  if (!isMobile.value) preloadDesktopBackgrounds()
  else if (!showCRT.value) clearRageEffects()
}

// 背景轮播
let desktopRequested = false
const backgroundIndex = ref(0)
const outgoingBackgroundIndex = ref<number | null>(null)

const BACKGROUND_HOLD_MS = 12_000
// Normally animationend settles the fade. This guard also covers a removed or hidden stage.
const BACKGROUND_TRANSITION_TIMEOUT_MS = 3_000
let backgroundCarouselTimer: ReturnType<typeof setTimeout> | null = null
let backgroundTransitionTimer: ReturnType<typeof setTimeout> | null = null

function scheduleBackgroundAdvance() {
  if (BACKGROUND_IMAGE_COUNT < 2 || document.hidden || isMobile.value ||
      backgroundCarouselTimer !== null || backgroundTransitionTimer !== null) return
  backgroundCarouselTimer = setTimeout(advanceBackground, BACKGROUND_HOLD_MS)
}

// Let an in-progress crossfade settle. Only pause the idle countdown.
function syncCarousel() {
  if (isMobile.value) finishBackgroundTransition()
  if (document.hidden || isMobile.value) {
    if (backgroundCarouselTimer !== null) clearTimeout(backgroundCarouselTimer)
    backgroundCarouselTimer = null
  } else {
    scheduleBackgroundAdvance()
  }
}

function advanceBackground() {
  backgroundCarouselTimer = null
  if (document.hidden || isMobile.value) return
  const next = nextWallpaper(backgroundIndex.value)
  if (next === backgroundIndex.value) {
    preloadDesktopBackgrounds(true)
    scheduleBackgroundAdvance()
    return
  }
  outgoingBackgroundIndex.value = backgroundIndex.value
  backgroundIndex.value = next
  backgroundTransitionTimer = setTimeout(finishBackgroundTransition, BACKGROUND_TRANSITION_TIMEOUT_MS)
}

function finishBackgroundTransition() {
  if (backgroundTransitionTimer === null) return
  clearTimeout(backgroundTransitionTimer)
  backgroundTransitionTimer = null
  outgoingBackgroundIndex.value = null
  scheduleBackgroundAdvance()
}

function preloadDesktopBackgrounds(retry = false) {
  if (desktopRequested && !retry) return
  desktopRequested = true
  const initial = getInitialBackgroundPaths(theme.isDark).map(preloadWallpaper)
  getDeferredBackgroundPaths(theme.isDark).forEach(preloadWallpaper)
  void Promise.all(initial).then(() => {
    if (backgroundIndex.value === 0 && outgoingBackgroundIndex.value === null &&
        (!wallpaper(LIGHT_BG_PATHS[0]) || !wallpaper(DARK_BG_PATHS[0]))) {
      backgroundIndex.value = nextWallpaper(0)
    }
  })
}

const showHalo = useClickHalo()

// Match the empty surface itself, never a control nested inside it.
// New cards and popups opt out automatically.
function isWallpaperEvent(event: MouseEvent) {
  if (event.defaultPrevented ||
      event.button !== 0 || !event.detail || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey ||
      ('pointerType' in event && event.pointerType !== 'mouse') ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const target = event.target
  return target === event.currentTarget ||
    (target instanceof Element && target.matches('.region-anchor, [data-wallpaper-space]'))
}

// Edge may create a range even on an empty background. Stop the second
// press before selection starts, without touching card text or drag selection.
function preventWallpaperSelection(event: MouseEvent) {
  if (event.detail >= 2 && isWallpaperEvent(event)) event.preventDefault()
}

function onWallpaperClick(event: MouseEvent) {
  if (!isWallpaperEvent(event) || window.getSelection()?.isCollapsed === false) return
  const { clientX: x, clientY: y } = event
  showHalo(x, y)
  if (isMobile.value || !isExpanded.value || isCollapsing.value) return
  const double = event.detail % 2 === 0
  const called = petRef.value?.signal(x, y, double)
  if ((double || called) && !theme.isDark) backgroundLayerRef.value?.triggerRipple(x, y)
}

let stopVisit: (() => void) | undefined
onMounted(() => {
  stopVisit = recordHomeVisit()
  detectMobile()
  window.addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', syncCarousel)
  if (!isMobile.value) {
    preloadDesktopBackgrounds()
    scheduleBackgroundAdvance()
  }
  const url = new URL(window.location.href)
  const shouldOpenCommunity = url.searchParams.get('open') === 'community'
  if (shouldOpenCommunity) {
    communityDeepLink.value = true
    url.searchParams.delete('open')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }
  // 留言深链优先强制展开；普通访问继续记住上一次的展开状态。
  awaitingExpansion.value = !isMobile.value && (shouldOpenCommunity || restoresHome())
  document.addEventListener('visibilitychange', scheduleRestore)
  scheduleRestore()
})

onBeforeUnmount(() => {
  stopVisit?.()
  cancelWelcomeTimeout()
  clearTimeout(expandTimer)
  document.removeEventListener('visibilitychange', scheduleRestore)
  window.removeEventListener('resize', onResize)
  document.removeEventListener('visibilitychange', syncCarousel)
  if (backgroundCarouselTimer) clearTimeout(backgroundCarouselTimer)
  if (backgroundTransitionTimer) clearTimeout(backgroundTransitionTimer)
  if (ringsSmoothId) cancelAnimationFrame(ringsSmoothId)
  stopSignalCheck()
  clearRageEffects()
})

</script>

<template>
  <main class="relative w-full min-h-dvh overflow-hidden bg-background isolate"
    :class="{ 'welcome-active': !welcomeReady }"
    @mousedown="preventWallpaperSelection" @click="onWallpaperClick">
    <BackgroundLayer v-if="!isMobile"
      ref="backgroundLayerRef"
      class="select-none"
      :dark="theme.isDark"
      @settled="finishBackgroundTransition"
      :current-index="backgroundIndex"
      :outgoing-index="outgoingBackgroundIndex"
      :artwork-enabled="!isMobile"
      :rings-opacity="ringsOpacity"
      :rings-speed="ringsSpeed"
      :rings-base-radius="ringsBaseRadius"
    />
    <!-- 睁眼动画（仅亮色；图层在背景之上、内容之下，不遮挡内容） -->
    <img v-if="showEye" :src="eyeSrc" :class="['rage-eye select-none', { sharp: eyeSharp }]" alt="" aria-hidden="true" />
    <!-- Keep the corners visible, but prevent stacked dialogs while the notice loads. -->
    <div v-if="!isMobile" class="contents" :inert="!welcomeReady">
      <ThemeToggle />
      <AdminAuth />
      <GestureToggle
        @palm="!isExpanded && toggle()"
        @pinch="isExpanded && toggle()"
        @snap="musicStore.togglePlay()"
        @middle-finger="onMiddleFinger"
        @swipe="onSwipe"
      />
    </div>
    <!-- 折叠期间保持挂载（isExpanded || isCollapsing），卡片坍塌动画结束后一起移除 -->
    <Teleport to="body">
      <PetSwitcher ref="petRef" v-if="!isMobile && (isExpanded || isCollapsing)"
        :collapsing="isCollapsing" :reading="diaryNotebook?.reading" @rage="onPetRage" @rage-start="onRageStart" />
    </Teleport>
    <Teleport to="body">
      <CRTShutdown :show="showCRT" />
    </Teleport>

    <WelcomeDialog v-if="!isMobile && welcomeRequired && !welcomeReady" :avatar="desktopAvatar" @preview-cards="tourPreview = $event" @opened="cancelWelcomeTimeout" @ready="releaseHome" />
    <Teleport to="body">
      <HomeDrift
        v-if="!isMobile && welcomeReady"
        :inert="rageShutdown || diaryOpen || communityOpen"
        :allow-opening="!communityDeepLink && !communityOpen && !diaryOpen && !rageShutdown"
        :enabled="!(awaitingExpansion && communityDeepLink) && !isExpanded && !isCollapsing && !rageShutdown && !diaryOpen && !communityOpen"
        @diary="openDriftDiary"
        @inbox="openDriftInbox"
      />
    </Teleport>
    <Dialog :open="diaryOpen" @update:open="changeDiaryOpen">
    <!-- 桌面端：5 区域环绕 -->
    <template v-if="!isMobile">
      <!-- 音频可视化：环形频谱，环住头像 -->
      <div v-if="!rageShutdown" data-wallpaper-space class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20">
        <AudioVisualizer :size="360" :inner-radius="72" :bar-max-length="75" />
      </div>

      <!-- 中心头像 + 名称简介（名称在上方发光，简介在下方） -->
      <div v-if="!rageShutdown" class="absolute top-1/2 left-1/2 w-0 h-0 z-30">
        <div
          class="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 avatar-eye-fade"
          :class="{ 'is-faded': showEye }"
        >
          <div ref="desktopAvatar" :class="['avatar-spin-layer', avatarSpinClass]">
            <AvatarCore :size="110" @click="toggle(true)" />
          </div>
        </div>
        <!-- 名称：头像上方，大号发光（位置用 CSS class 定位，不用 inline style，否则 transition 无法覆盖） -->
        <Transition name="name-up">
          <div v-if="!isExpanded && !tourPreview" class="name-label absolute top-0 left-1/2 pointer-events-none select-none whitespace-nowrap">
            <p class="font-script text-[66px] tracking-wider text-brand-sky-bright"
               style="text-shadow: 0 0 12px hsl(var(--color-sky) / 0.6), 0 0 30px hsl(var(--color-sky) / 0.35), 0 0 60px hsl(var(--color-sky) / 0.15), 0 2px 4px rgba(0,0,0,0.15);">
              {{ publicProfile.name }}
            </p>
          </div>
        </Transition>
        <!-- 简介：头像下方 -->
        <Transition name="intro-fade">
          <div v-if="!isExpanded && !tourPreview" class="bio-label absolute top-0 left-1/2 pointer-events-none select-none whitespace-nowrap">
            <p class="bio-copy text-[20px] tracking-wider text-brand-sky-deep" style="font-family: KaiTi, STKaiti, serif;">{{ publicProfile.tagline }}</p>
          </div>
        </Transition>
      </div>

      <!-- 区域 0：左上（热力图 + 技术栈） -->
      <div class="region-anchor region-tl" data-pet-stop="code">
        <div
          :class="['region-inner', { visible: cardsVisible, 'interaction-disabled': !cardsVisible || isCollapsing, 'shutting-down': rageShutdown }, regionCollapseClass(0)]"
          :inert="!isExpanded || isCollapsing || rageShutdown"
          :aria-hidden="!isExpanded || isCollapsing || rageShutdown"
          style="--shutdown-delay: 0ms"
        >
          <div class="flex gap-3">
            <HeatmapPanel :compact="isCompact" />
            <LanguagePanel v-if="!isCompact" />
          </div>
        </div>
      </div>

      <!-- 区域 1：左下（日历 bento：左月视图 | 右 星期+节日+待办，等高） -->
      <div class="region-anchor region-bl" data-pet-stop="calendar">
        <div
          :class="['region-inner', { visible: cardsVisible, 'interaction-disabled': !cardsVisible || isCollapsing, 'shutting-down': rageShutdown }, regionCollapseClass(1)]"
          :inert="!isExpanded || isCollapsing || rageShutdown"
          :aria-hidden="!isExpanded || isCollapsing || rageShutdown"
          style="--shutdown-delay: 150ms"
        >
          <div class="flex gap-3 items-stretch">
            <CalendarMonth :show-diary="isCompact" />
            <div v-if="!isCompact" class="flex flex-col gap-2 flex-1">
              <TodayCard class="flex-1" />
              <UpcomingHolidays class="flex-1" />
              <TodoList class="flex-1" />
            </div>
          </div>
        </div>
      </div>

      <!-- 区域 2：中下（博客） -->
      <div class="region-anchor region-bc" data-pet-stop="blog">
        <div
          :class="['region-inner', { visible: cardsVisible, 'interaction-disabled': !cardsVisible || isCollapsing, 'shutting-down': rageShutdown }, regionCollapseClass(2)]"
          :inert="!isExpanded || isCollapsing || rageShutdown"
          :aria-hidden="!isExpanded || isCollapsing || rageShutdown"
          style="--shutdown-delay: 300ms"
        >
          <BlogUpdates
            :article-count="isCompact ? 2 : 3"
            :auto-open-community="communityDeepLink && welcomeReady"
            :community-open="communityOpen"
            @community-open="openCommunity"
          />
        </div>
      </div>

      <!-- 区域 3：右下（胶片 + 控制） -->
      <div class="region-anchor region-br" data-pet-stop="music">
        <div
          :class="['region-inner', { visible: cardsVisible, 'interaction-disabled': !cardsVisible || isCollapsing, 'shutting-down': rageShutdown }, regionCollapseClass(3)]"
          :inert="!isExpanded || isCollapsing || rageShutdown"
          :aria-hidden="!isExpanded || isCollapsing || rageShutdown"
          style="--shutdown-delay: 450ms"
        >
          <div class="flex gap-3 items-center">
            <MusicVinyl v-if="!isCompact" @seek="player?.seekSeconds($event)" />
            <div id="desktop-transport" class="contents" />
          </div>
        </div>
      </div>

      <!-- 区域 4：右上（设备状态） -->
      <div class="region-anchor region-tr" data-pet-stop="status">
        <div
          :class="['region-inner', { visible: cardsVisible, 'interaction-disabled': !cardsVisible || isCollapsing, 'shutting-down': rageShutdown }, regionCollapseClass(4)]"
          :inert="!isExpanded || isCollapsing || rageShutdown"
          :aria-hidden="!isExpanded || isCollapsing || rageShutdown"
          style="--shutdown-delay: 600ms"
        >
          <DeviceStatus ref="desktopStatus" />
        </div>
      </div>
    </template>

    <MobileHome v-else :community-open="communityOpen" @community-open="openCommunity">
      <div id="mobile-transport" class="contents" />
    </MobileHome>

    <!-- Only the controls change containers on rotation. The audio stays attached. -->
    <MusicControls ref="player" :is-compact="isCompact" :mobile="isMobile"
      :target="isMobile ? '#mobile-transport' : '#desktop-transport'" />

      <DiaryWindow :active="diaryOpen" :initial-day="selectedDay" v-if="diaryOpen || diaryClosing" ref="diaryNotebook" @close-auto-focus="restoreDiaryFocus" />
    </Dialog>
    <BlogCommunityDialog v-if="communityMounted" v-model:open="communityOpen" />

    <!-- 提示文字 -->
    <Transition name="fade">
      <div
        v-if="!isMobile && !isExpanded && !tourPreview && !rageShutdown"
        class="absolute bottom-[8%] left-1/2 -translate-x-1/2 text-[11px] text-muted-foreground/85 tracking-[0.2em] uppercase pointer-events-none z-30"
      >
        点击头像展开 · Click to expand
      </div>
    </Transition>

  </main>
</template>

<style scoped>
/* ===== 老普睁眼（背景之上、内容之下） ===== */
.rage-eye {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(200vh, 200vw);
  height: auto;
  z-index: -5;
  opacity: 0;
  filter: blur(6px);
  pointer-events: none;
  animation: rage-eye-in 0.7s ease-out forwards;
  /* t=2.3s 渐变：blur 渐变(0.3s) + opacity 渐变(0.5s) */
  transition: filter 0.3s ease-out, opacity 0.5s ease-out;
}
.rage-eye.sharp {
  filter: blur(4px);
  opacity: 0.5 !important; /* 覆盖 @keyframes 动画的 opacity（动画优先级 > 普通声明） */
}
@keyframes rage-eye-in {
  to { opacity: 0.3; }
}
/* 睁眼时中央头像同步 0.3s 渐隐，避免遮住瞳孔 */
.avatar-eye-fade {
  transition: opacity 0.3s ease-out;
}
.avatar-eye-fade.is-faded {
  opacity: 0;
}

/* ===== 头像自转 ===== */
.avatar-spin-layer {
  will-change: transform;
}
.avatar-spin-layer.spin-forward {
  animation: spin-forward 1.4s cubic-bezier(0.37, 0, 0.63, 1) forwards;
}
.avatar-spin-layer.spin-backward {
  animation: spin-backward 0.7s cubic-bezier(0.37, 0, 0.63, 1) forwards;
}
@keyframes spin-forward {
  from { transform: rotate(0deg); }
  to   { transform: rotate(-360deg); }
}
@keyframes spin-backward {
  from { transform: rotate(-360deg); }
  to   { transform: rotate(0deg); }
}

/* ===== 区域定位 =====
   每个区域用 top/left/right/bottom 锚定到四角 + 中下
*/
.region-anchor {
  position: absolute;
  z-index: 20;
}
.region-tl { bottom: 60%; right: 53%; }
.region-tr { bottom: 55%; left: 60%; }
.region-bl { top: 55%; right: 63%; }
.region-bc { top: 60%; left: 50%; }
.region-br { top: 53%; left: 66%; }

/* ===== 响应式紧凑：≤1200px 等比缩小 + 更紧凑的间距 ===== */
@media (max-width: 1200px) {
  .region-anchor {
    transform: scale(0.88);
  }
  /* 往中心收紧间距（缩小 right/left,放大 bottom/top = 更接近中心） */
  .region-tl { bottom: 55%; right: 55%; }
  .region-tr { bottom: 58%; left: 56%; }
  .region-bl { top: 50%; right: 65%; }
  .region-bc { top: 60%; left: 49%; }
  .region-br { top: 48%; left: 68%; }
  /* 动画偏移量缩小 */
  .region-tl .region-inner {
    --init-x: clamp(60px, 10vw, 140px);
    --init-y: clamp(50px, 8vw, 120px);
  }
  .region-bl .region-inner {
    --init-x: clamp(40px, 8vw, 100px);
    --init-y: calc(-1 * clamp(40px, 8vw, 100px));
  }
  .region-bc .region-inner {
    --init-y: calc(-1 * clamp(40px, 8vw, 100px));
  }
  .region-br .region-inner {
    --init-x: calc(-1 * clamp(40px, 8vw, 100px));
    --init-y: calc(-1 * clamp(40px, 8vw, 100px));
  }
  .region-tr .region-inner {
    --init-x: calc(-1 * clamp(40px, 8vw, 100px));
    --init-y: clamp(40px, 8vw, 100px);
  }
}

/* ===== 区域动画层 =====
   父层只负责位移/缩放；透明度放在玻璃卡片自身，避免父层 opacity 隔断 backdrop-filter。
   初始：朝中心方向偏移 + scale(0.3)，内部卡片 opacity(0)
   展开：归位 + scale(1)，内部卡片 opacity(1)
   延迟：左上 0 → 左下 180 → 中下 360 → 右下 540 → 右上 720
*/
.region-inner {
  opacity: 1;
  pointer-events: none;
  transform: translate(var(--init-x, 0px), var(--init-y, 0px)) scale(0.3);
  transition: transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1);
  transition-delay: var(--delay, 0ms);
}
.region-inner :deep(.card-3d) {
  opacity: 0;
  transition:
    transform 0.4s cubic-bezier(0.23, 1, 0.32, 1),
    box-shadow 0.45s ease-out,
    opacity 0.6s ease-out;
  transition-delay: 0ms, 0ms, var(--delay, 0ms);
}
.region-inner.visible {
  pointer-events: auto;
  transform: translate(0, 0) scale(1);
}
.region-inner.visible :deep(.card-3d) {
  opacity: 1;
}
.region-inner.interaction-disabled {
  pointer-events: none;
}
.region-inner.interaction-disabled :deep(.card-3d) {
  opacity: 0;
  transition-delay: 0ms;
}
/* The modal keeps the cards inert. Reverse promptly when readers advance. */
.welcome-active .region-inner:not(.visible) {
  transition: transform .46s ease-in;
}
.welcome-active .region-inner:not(.visible) :deep(.card-3d) {
  transition: opacity .34s ease-in;
}
.welcome-active .region-inner.visible {
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .welcome-active .region-inner:not(.visible),
  .welcome-active .region-inner:not(.visible) :deep(.card-3d) { transition: none; }
}
/* CRT 关机特效：父层负责收缩，卡片自身负责亮度与透明度，避免中断背景模糊。 */
.region-inner.shutting-down {
  animation: card-crt-motion 0.55s ease-in forwards;
  animation-delay: var(--shutdown-delay, 0ms);
}
.region-inner.shutting-down :deep(.card-3d) {
  animation: card-crt-surface 0.55s ease-in forwards;
  animation-delay: var(--shutdown-delay, 0ms);
}
@keyframes card-crt-motion {
  0%   { transform: translate(0,0) scale(1); }
  10%  { transform: translate(0,0) scale(1); }
  14%  { transform: translate(0,0) scale(1.02); }
  18%  { transform: translate(0,0) scale(1.02); }
  22%  { transform: translate(0,0) scale(1.01); }
  28%  { transform: translate(0,0) scale(1.02); }
  45%  { transform: translate(0,0) scale(0.94); }
  75%  { transform: scale(0.35); }
  100% { transform: scale(0.08); }
}
@keyframes card-crt-surface {
  0%   { opacity: 1; filter: brightness(1); }
  10%  { opacity: 1; filter: brightness(6); }
  14%  { opacity: 1; filter: brightness(2.5); }
  18%  { opacity: 1; filter: brightness(7); }
  22%  { opacity: 0.9; filter: brightness(1.2); }
  28%  { opacity: 1; filter: brightness(4.5); }
  45%  { opacity: 0.7; filter: brightness(1); }
  75%  { opacity: 0.25; filter: brightness(0.4); }
  100% { opacity: 0; filter: brightness(0); }
}

/* 每个区域的"朝中心偏移"方向 + 延迟
   偏移量：clamp(80px, 12vw, 180px)，朝中心方向
*/
.region-tl .region-inner {
  --init-x: clamp(120px, 16vw, 240px);   /* 朝右下（中心方向） */
  --init-y: clamp(100px, 14vw, 200px);
  --delay: 0ms;
}
.region-bl .region-inner {
  --init-x: clamp(80px, 12vw, 180px);   /* 朝右上 */
  --init-y: calc(-1 * clamp(80px, 12vw, 180px));
  --delay: 180ms;
}
.region-bc .region-inner {
  --init-x: 0px;                         /* 朝正上 */
  --init-y: calc(-1 * clamp(80px, 12vw, 180px));
  --delay: 360ms;
  /* 中下区域需要 translateX(-50%) 居中，并入 transform */
  transform: translateX(-50%) translate(0, var(--init-y)) scale(0.3);
}
.region-bc .region-inner.visible {
  transform: translateX(-50%) translate(0, 0) scale(1);
}
.region-br .region-inner {
  --init-x: calc(-1 * clamp(80px, 12vw, 180px));  /* 朝左上 */
  --init-y: calc(-1 * clamp(80px, 12vw, 180px));
  --delay: 540ms;
}
.region-tr .region-inner {
  --init-x: calc(-1 * clamp(80px, 12vw, 180px));  /* 朝左下 */
  --init-y: clamp(80px, 12vw, 180px);
  --delay: 720ms;
}

/* ===== 通用过渡 ===== */
/* 名称/简介 固定位置（用 CSS class，不用 inline style，否则 Vue transition 无法动画 transform） */
.name-label  { transform: translate(-50%, -200px); }
.bio-label   { transform: translate(-50%, 120px); }
.bio-copy    { text-shadow: 0 1px 2px rgba(255, 255, 255, 0.8); }
:global(.dark) .bio-copy { text-shadow: none; }

/* 名称：向上偏移消失 + 下方重新出现 */
.name-up-leave-active {
  transition: all 0.5s ease-in !important;
}
.name-up-leave-to {
  opacity: 0 !important;
  transform: translate(-50%, -260px) !important;
}
.name-up-enter-active {
  transition: all 0.4s ease-out 0.2s;
}
.name-up-enter-from {
  opacity: 0;
  transform: translate(-50%, -160px);
}

/* 简介 */
.intro-fade-leave-active {
  transition: all 0.4s ease-in !important;
}
.intro-fade-leave-to {
  opacity: 0 !important;
  transform: translate(-50%, 180px) !important;
}
.intro-fade-enter-active {
  transition: all 1s ease-out 0.2s;
}
.intro-fade-enter-from {
  opacity: 0;
  transform: translate(-50%, 150px);
}

/* 收起: 5 个区域各自朝中心方向移动 + 缩放消失 */
/* 0=左上(热力图) -> 右下 */
.collapse-0 { animation: col-tl 0.6s ease-in forwards; }
@keyframes col-tl {
  from { transform: translate(0, 0) scale(1); }
  to   { transform: translate(20rem, 10rem) scale(0.2); }
}
/* 1=左下(日历) -> 右上 */
.collapse-1 { animation: col-bl 0.6s ease-in forwards; }
@keyframes col-bl {
  from { transform: translate(0, 0) scale(1); }
  to   { transform: translate(25rem, -15rem) scale(0.2); }
}
/* 2=中下(博客) -> 正上 */
.collapse-2 { animation: col-bc 0.6s ease-in forwards; }
@keyframes col-bc {
  from { transform: translate(-50%, 0) scale(1); }
  to   { transform: translate(-50%, -7rem) scale(0.2); }
}
/* 3=右下(音乐) -> 左上 */
.collapse-3 { animation: col-br 0.6s ease-in forwards; }
@keyframes col-br {
  from { transform: translate(0, 0) scale(1); }
  to   { transform: translate(-20rem, -10rem) scale(0.2); }
}
/* 4=右上(设备) -> 左下 */
.collapse-4 { animation: col-tr 0.6s ease-in forwards; }
@keyframes col-tr {
  from { transform: translate(0, 0) scale(1); }
  to   { transform: translate(-10rem, 10rem) scale(0.2); }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--duration-normal) var(--ease-out);
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .region-inner,
  .region-inner.visible {
    transition: none;
    transition-delay: 0ms;
  }
  .region-inner :deep(.card-3d) {
    transition: none;
    transition-delay: 0ms;
  }
  .avatar-spin-layer.spin-forward,
  .avatar-spin-layer.spin-backward {
    animation: none;
  }
}
</style>
