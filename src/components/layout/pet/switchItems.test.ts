import { createPinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { usePetEnvStore } from '@/stores/petEnv'
import { petSwitchItems } from './switchItems'

vi.mock('@/stores/music', () => ({ useMusicStore: () => ({ isPlaying: false }) }))

afterEach(() => { vi.unstubAllGlobals() })

it('offers both other pets, restores the selection on reload and ignores invalid storage', async () => {
  const saved = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key),
    setItem: (key: string, value: string) => saved.set(key, value),
  })
  const env = usePetEnvStore(createPinia())
  const menu = () => petSwitchItems(env, false)
  expect(env.activePetType).toBe('static')
  expect(menu().map(item => item.label)).toEqual(['唤出U酱！', '唤出七草日花'])
  menu()[1].action()
  await nextTick()
  expect(usePetEnvStore(createPinia()).activePetType).toBe('nichika')
  expect(menu().map(item => item.label)).toEqual(['唤醒普瑞赛斯', '唤出U酱！'])
  menu()[1].action()
  await nextTick()
  expect(usePetEnvStore(createPinia()).activePetType).toBe('live2d')
  expect(menu().map(item => item.label)).toEqual(['唤醒普瑞赛斯', '唤出七草日花'])
  saved.set('pet_active_type', 'unknown')
  expect(usePetEnvStore(createPinia()).activePetType).toBe('static')
})

it('hides switches while singing and checks anger again on activation', () => {
  const env = usePetEnvStore(createPinia())
  const items = petSwitchItems(env, false)
  expect(petSwitchItems(env, true)).toEqual([])
  env.isRageActive = true
  expect(petSwitchItems(env, false).every(item => item.disabled)).toBe(true)
  items[1].action()
  expect(env.activePetType).toBe('static')
})
