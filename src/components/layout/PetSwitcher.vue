<script setup lang="ts">
/**
 * 桌宠切换编排器
 * - 保留常驻角色，按歌曲的声部邀请其他桌宠
 * - Transition 动画控制入场/离场
 * - 暴怒期间禁止切换
 */
import { computed, defineAsyncComponent, h, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useMusicStore } from '@/stores/music'
import { useAdminStore } from '@/stores/admin'
import { usePetEnvStore } from '@/stores/petEnv'
import DesktopPet from './DesktopPet.vue'
import Live2DPet from './Live2DPet.vue'
import { useSongGuest } from './pet/useSongGuest'
import { duetEntrance } from './pet/usePetPlacement'

import type { DiaryPage } from '@/api/diary'
import { useDiaryVoice } from './pet/useDiaryVoice'

const props = defineProps<{ collapsing: boolean; reading?: DiaryPage | null }>()
const emit = defineEmits<{ rage: []; rageStart: [] }>()

const petEnv = usePetEnvStore()
watch(() => props.collapsing, active => { petEnv.isCollapsing = active }, { immediate: true })
useDiaryVoice(() => props.reading ?? null)
const admin = useAdminStore()
const music = useMusicStore()
// Preserve the visitor's resident choice (and U's loaded Live2D model).
const duet = computed(() => music.isPlaying && !!music.duet)
const residentU = computed(() => petEnv.activePetType === 'live2d')
const { guest, greeting } = useSongGuest()
// Only one Nichika instance. Promoting a singer changes her role in place,
// and a quick replay can cancel the slide-out without rebuilding WebGL.
const resident = computed(() => petEnv.activePetType === 'nichika')
const showNichika = computed(() => resident.value || guest.value || petEnv.nichikaInteracting)
const mounted = ref(false)
const visiting = ref(false)
function releaseSinger() {
  if (!showNichika.value) mounted.value = false
}
// Keep the dialog chunk out of the initial download, even for administrators.
const BalanceDialog = defineAsyncComponent(() => import('./pet/BalanceDialog.vue'))
const balancesOpen = ref<boolean>()
function showBalances() {
  if (admin.isLoggedIn && !petEnv.dialogActive) balancesOpen.value = true
}
watch(() => admin.secret, () => { balancesOpen.value = undefined }, { flush: 'sync' })
// Watch only portal roots, including exit transitions and stacked dialogs.
// Do not observe the changing DOM inside a dialog (lyrics, lists, etc.).
const syncDialog = () => {
  const panels = document.querySelectorAll<HTMLElement>('body > [data-home-dialog], body > .notebook-overlay .notebook-card')
  petEnv.dialogPanel = panels.item(panels.length - 1)
}
const portals = new MutationObserver(syncDialog)
onMounted(() => {
  portals.observe(document.body, { childList: true })
  syncDialog()
})
onBeforeUnmount(() => {
  portals.disconnect()
  petEnv.isCollapsing = false
  petEnv.dialogPanel = null
})

const desktopPetRef = ref<InstanceType<typeof DesktopPet> | null>(null)
const live2DPetRef = ref<InstanceType<typeof Live2DPet> | null>(null)
// A manual interaction may extend an existing visit, never start a new one.
const visitingU = computed<boolean>(wasVisiting =>
  !residentU.value && (music.harmonyGuest || (!!wasVisiting && !!live2DPetRef.value?.interacting)))

const SpinePet = defineAsyncComponent({
  loader: () => import('./SpinePet.vue'),
  // A broken or stale lazy chunk must not strand a visitor without a switch menu.
  // A missing guest chunk must not offer to replace a working resident.
  errorComponent: () => resident.value ? h('button', {
    type: 'button',
    class: 'fixed bottom-4 right-4',
    onClick: () => { petEnv.activePetType = 'static' },
  }, '日花加载失败，切回普瑞赛斯') : h('span', { hidden: true }),
})
const spinePetRef = ref<InstanceType<typeof SpinePet> | null>(null)
// Decide only at entrance. Don't bind dragging or the resident's walk to
// the guest's position or make the parent render on every animation frame.
const entrance = ref<ReturnType<typeof duetEntrance>>()
watch([duet, () => petEnv.activePetType], ([playing, type]) => {
  entrance.value = playing ? duetEntrance(type, getPetCenter(), window.innerWidth, window.innerHeight) : undefined
}, { immediate: true })
watch([showNichika, resident], ([show, regular]) => {
  if (show) {
    visiting.value = !regular
    mounted.value = true
  } else if (!spinePetRef.value) {
    // Async component still loading: there is no leave animation to finish.
    releaseSinger()
  }
}, { immediate: true })

function provoke() {
  if (petEnv.activePetType === 'static') {
    desktopPetRef.value?.provoke()
  } else if (petEnv.activePetType === 'nichika') {
    spinePetRef.value?.provoke?.()
  } else {
    // Live2D 中指 → 切 angry 表情
    live2DPetRef.value?.provokeLive2D?.()
  }
}
/** 返回当前活跃桌宠的屏幕中心坐标，供手势切主题使用 */
function getPetCenter(): { x: number; y: number } {
  const center = {
    static: desktopPetRef.value,
    live2d: live2DPetRef.value,
    nichika: spinePetRef.value,
  }[petEnv.activePetType]
  return center?.getCenter?.() ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }
}
function signal(x: number, y: number, double: boolean) {
  if (petEnv.activePetType === 'static') return desktopPetRef.value?.signal(x, y, double)
  if (petEnv.activePetType === 'nichika') return spinePetRef.value?.signal?.(x, y, double)
  if (double) return live2DPetRef.value?.wakeFromWallpaper()
}

defineExpose({ provoke, getPetCenter, signal })

function onRageStart() { emit('rageStart') }
function onRage() { emit('rage') }
</script>

<template>
  <div data-pet-layer :class="{ foreground: petEnv.dialogActive }">
    <Transition name="pet-fade">
      <DesktopPet
        v-if="petEnv.activePetType === 'static' || duet"
        :guest-start="entrance?.priestess"
        ref="desktopPetRef"
        @balances="showBalances"
        @rage="onRage"
        @rage-start="onRageStart"
      />
    </Transition>

    <Transition name="pet-fade">
      <Live2DPet v-if="visitingU || residentU"
        :guest-start="entrance?.live2d"
        ref="live2DPetRef" @balances="showBalances" />
    </Transition>
    <Transition v-if="mounted" appear :name="visiting ? 'guest' : 'pet-fade'" @after-leave="releaseSinger">
      <SpinePet v-show="showNichika" ref="spinePetRef" :guest="visiting" :present="showNichika"
        :guest-right="entrance?.nichikaRight" :song-greeting="greeting" @balances="showBalances" />
    </Transition>
  </div>
  <BalanceDialog v-if="admin.isLoggedIn && balancesOpen !== undefined" v-model:open="balancesOpen" />
</template>

<style scoped>
/* Mounted on expansion. Keep the entire pet and its bubbles above lingering
   drift lines (45), below dialog backdrops (50) until a panel takes focus. */
[data-pet-layer] { position: relative; z-index: 46; }
.foreground { z-index: 220; }
.foreground > :deep(.fixed) { pointer-events: auto; }
.foreground :deep(.question-cloud-wrapper),
.foreground :deep(.weather-bubble) { display: none; }
.pet-fade-enter-active {
  transition: opacity 0.35s ease-out, transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.pet-fade-leave-active {
  transition: opacity 0.25s ease-in, transform 0.25s ease-in;
}
.pet-fade-enter-from {
  opacity: 0;
  transform: scale(0.3);
}
.pet-fade-leave-to {
  opacity: 0;
  transform: scale(0.3);
}
@media (prefers-reduced-motion: no-preference) {
  .guest-enter-active, .guest-leave-active {
    transition: transform .46s cubic-bezier(.2,.76,.28,1), opacity .28s;
  }
  .guest-leave-active { transition-timing-function: ease-in; }
  .guest-enter-from, .guest-leave-to { transform: translateX(var(--guest-exit)); opacity: 0; }
}
</style>
