<script setup lang="ts">
/**
 * 桌宠切换编排器
 * - 常驻角色只有一位，日花可以按歌曲临时出场
 * - Transition 动画控制入场/离场
 * - 暴怒期间禁止切换
 */
import { defineAsyncComponent, h, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useAdminStore } from '@/stores/admin'
import { usePetEnvStore } from '@/stores/petEnv'
import DesktopPet from './DesktopPet.vue'
import Live2DPet from './Live2DPet.vue'
import { useSongGuest } from './pet/useSongGuest'
import SongGuest from './pet/NichikaSongGuest.vue'

const emit = defineEmits<{ rage: []; rageStart: [] }>()

const petEnv = usePetEnvStore()
const admin = useAdminStore()
const { guest, greeting } = useSongGuest()
// Keep the same canvas during the slide out, even if playback resumes halfway.
const guestMounted = ref(guest.value)
watch(guest, show => {
  if (show || petEnv.activePetType === 'nichika') guestMounted.value = show
})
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
  petEnv.dialogPanel = null
})

const desktopPetRef = ref<InstanceType<typeof DesktopPet> | null>(null)
const live2DPetRef = ref<InstanceType<typeof Live2DPet> | null>(null)

const SpinePet = defineAsyncComponent({
  loader: () => import('./SpinePet.vue'),
  // A broken or stale lazy chunk must not strand a visitor without a switch menu.
  errorComponent: () => h('button', {
    type: 'button',
    class: 'fixed bottom-4 right-4',
    onClick: () => { petEnv.activePetType = 'static' },
  }, '日花加载失败，切回普瑞赛斯'),
})
const spinePetRef = ref<InstanceType<typeof SpinePet> | null>(null)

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
    <SongGuest v-if="guestMounted && petEnv.activePetType !== 'nichika'"
      :visible="guest" :greeting="greeting" @departed="guestMounted = guest" />
    <Transition name="pet-fade">
      <DesktopPet
        v-if="petEnv.activePetType === 'static'"
        ref="desktopPetRef"
        @balances="showBalances"
        @rage="onRage"
        @rage-start="onRageStart"
      />
    </Transition>

    <Transition name="pet-fade">
      <Live2DPet v-if="petEnv.activePetType === 'live2d'" ref="live2DPetRef" @balances="showBalances" />
    </Transition>
    <Transition name="pet-fade">
      <SpinePet v-if="petEnv.activePetType === 'nichika'" ref="spinePetRef" :song-greeting="greeting" @balances="showBalances" />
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
</style>
