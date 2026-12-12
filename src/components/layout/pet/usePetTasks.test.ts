import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { usePetTasks } from './usePetTasks'
import { clampPetPosition } from './usePetPlacement'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('pet effect lifetime', () => {
  it('expires overlapping batches by id, including delayed notes held through Vue proxies', () => {
    const scope = effectScope()
    const tasks = scope.run(usePetTasks)!
    const notes = ref<{ id: number; delay: number }[]>([])
    const first = { id: 1, delay: 299 }
    tasks.addEffects(notes, [first, { id: 2, delay: 0 }], 2500)
    expect(notes.value[0]).not.toBe(first)
    vi.advanceTimersByTime(1000)
    tasks.addEffects(notes, [{ id: 3, delay: 40 }], 2500)
    vi.advanceTimersByTime(1798)
    expect(notes.value.map(n => n.id)).toEqual([1, 2, 3])
    vi.advanceTimersByTime(200)
    expect(notes.value.map(n => n.id)).toEqual([3])
    vi.advanceTimersByTime(1000)
    expect(notes.value).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    scope.stop()
  })

  it('cancels all outstanding work and rejects delayed callbacks after switching pets', () => {
    const scope = effectScope()
    const tasks = scope.run(usePetTasks)!
    const list = ref<{ id: number; delay: number }[]>([])
    const callback = vi.fn()
    tasks.later(callback, 300)
    tasks.addEffects(list, [{ id: 1, delay: 120 }], 800)
    expect(vi.getTimerCount()).toBe(2)
    scope.stop()
    tasks.later(callback, 1400)
    tasks.addEffects(list, [{ id: 2, delay: 0 }], 800)
    expect(vi.getTimerCount()).toBe(0)
    expect(list.value).toHaveLength(1)
    expect(callback).not.toHaveBeenCalled()
  })
})

describe('pet bounds', () => {
  it.each([[130, 195], [280, 280]])('keeps a %i × %i pet in view after resize or drag', (w, h) => {
    vi.stubGlobal('window', { innerWidth: 960, innerHeight: 760 })
    expect(clampPetPosition(1370, 150, w, h)).toEqual({ x: 960 - w, y: 150 })
    expect(clampPetPosition(-10, 800, w, h)).toEqual({ x: 0, y: 760 - h })
    expect(clampPetPosition(70, 120, w, h)).toEqual({ x: 70, y: 120 })
    vi.stubGlobal('window', { innerWidth: 120, innerHeight: 140 })
    expect(clampPetPosition(30, 30, w, h)).toEqual({ x: 0, y: 0 })
  })
})
