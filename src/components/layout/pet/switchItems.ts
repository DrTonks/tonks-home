import { RefreshRight, Wallet } from '@element-plus/icons-vue'
import { PET_TYPES, type PetType, type usePetEnvStore } from '@/stores/petEnv'
import type { ContextMenuItem } from '../ContextMenu.vue'

const labels: Record<PetType, string> = {
  static: '唤醒普瑞赛斯',
  live2d: '唤出U酱！',
  nichika: '唤出七草日花',
}

type SwitchEnv = Pick<ReturnType<typeof usePetEnvStore>, 'activePetType' | 'canSwitch'>

export function balanceItem(action: () => void): ContextMenuItem {
  return { label: '模型余额', icon: Wallet, action }
}

export function petSwitchItems(env: SwitchEnv, singing: boolean): ContextMenuItem[] {
  if (singing) return []
  return PET_TYPES.filter(type => type !== env.activePetType).map(type => ({
    label: labels[type],
    icon: RefreshRight,
    disabled: !env.canSwitch(),
    action: () => {
      if (env.canSwitch()) env.activePetType = type
    },
  }))
}
