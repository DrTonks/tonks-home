/**
 * 共享环境状态 — 桌宠通过它感知环境事件（音乐/暴怒/切换中）。
 * DesktopPet 写入 isRageActive，PetSwitcher 写入 activePetType，
 * Live2DPet 挂载时读取 isMusicPlaying 决定是否进唱歌模式。
 */
import { ref, shallowRef, computed, watch } from 'vue'
import { defineStore } from 'pinia'
import { useMusicStore } from '@/stores/music'

export const PET_TYPES = ['static', 'live2d', 'nichika'] as const
export type PetType = (typeof PET_TYPES)[number]

const LS_PET_TYPE = 'pet_active_type'

function loadSavedPetType(): PetType {
  try {
    const saved = localStorage.getItem(LS_PET_TYPE)
    return PET_TYPES.find(type => type === saved) ?? 'static'
  } catch { /* ignore */ }
  return 'static'
}

export const usePetEnvStore = defineStore('petEnv', () => {
  const activePetType = ref<PetType>(loadSavedPetType())

  // 切换桌宠类型时持久化到 localStorage，刷新后自动恢复
  watch(activePetType, (type) => {
    try { localStorage.setItem(LS_PET_TYPE, type) } catch { /* ignore */ }
  })
  // Page-local cooldown survives collapse and pet switching, not a reload.
  const nextStrollAt = ref(0)
  const nextInterludeAt = ref(0)
  const isRageActive = ref(false)
  /** 主页折叠中（桌面宠根元素淡出） */
  const isCollapsing = ref(false)
  // A native dialog can still be loading its chunk. Reserve its slot as
  // soon as a pet requests it, before the dialog exists in the DOM.
  const petModal = ref<'priestess' | 'nichika'>()
  const dialogPanel = shallowRef<HTMLElement | null>(null)
  const dialogActive = computed(() => !!dialogPanel.value)
  /** Live2D 模型是否已加载完成（Live2DPet 写入，PetSwitcher 读取） */
  const isLive2DReady = ref(false)
  /** Live2D 加载是否出错（useLive2DModel 写入，PetSwitcher 读取以关闭 loading） */
  const isLive2DError = ref(false)
  /** 提问气泡是否激活（各桌宠通过它做气泡互斥） */
  const isQuestionActive = ref(false)

  const musicStore = useMusicStore()
  const isMusicPlaying = computed(() => musicStore.isPlaying)

  // An invitation on the original is temporary. A selected Nichika recording
  // always owns the vocal, even while her guest renderer is loading.
  const nichikaOnStage = ref(false)
  // Keep a manual interaction alive independently of the audio invitation.
  const nichikaInteracting = ref(false)
  const listeningToNichika = computed(() => musicStore.currentPerformance?.id === 'nichika' ||
    (activePetType.value !== 'nichika' && nichikaOnStage.value))

  /** 检查是否允许切换（暴怒中拒绝） */
  function canSwitch(): boolean {
    return !isRageActive.value
  }

  return {
    activePetType,
    nextStrollAt,
    nextInterludeAt,
    isRageActive,
    isCollapsing,
    dialogActive,
    petModal,
    dialogPanel,
    isLive2DReady,
    isLive2DError,
    isQuestionActive,
    isMusicPlaying,
    nichikaOnStage,
    nichikaInteracting,
    listeningToNichika,
    canSwitch,
  }
})
