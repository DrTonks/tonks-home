import { onScopeDispose, type Ref } from 'vue'

// 同一只桌宠共用一个定时器集合，切换、收起或卸载时一并取消。
export function usePetTasks() {
  const pending = new Set<ReturnType<typeof setTimeout>>()
  let disposed = false

  function later(callback: () => void, ms: number) {
    if (disposed) return
    const timer = setTimeout(() => {
      pending.delete(timer)
      callback()
    }, ms)
    pending.add(timer)
  }

  function addEffects<T extends { id: number; delay: number }>(
    list: Ref<T[]>, batch: T[], duration: number,
  ) {
    if (disposed || !batch.length) return
    list.value = [...list.value, ...batch]
    // Vue 代理与原始对象引用不同。按 id 整批回收，保留最后一个延迟动画和渲染余量。
    const ids = new Set(batch.map(item => item.id))
    const maxDelay = Math.max(...batch.map(item => item.delay))
    later(() => {
      list.value = list.value.filter(item => !ids.has(item.id))
    }, duration + maxDelay + 100)
  }

  onScopeDispose(() => {
    disposed = true
    pending.forEach(timer => clearTimeout(timer))
    pending.clear()
  })

  return { later, addEffects }
}
