import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('Priestess portrait cameo', () => {
  let createCameoClock: typeof import('./priestessCameo').createCameoClock

  beforeEach(async () => {
    vi.resetModules()
    createCameoClock = (await import('./priestessCameo')).createCameoClock
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: vi.fn() })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('requires one uninterrupted eligible period and records only a visible portrait', () => {
    const start = vi.fn()
    const clock = createCameoClock(start)
    clock.update(true)
    vi.advanceTimersByTime(44_999)
    clock.update(false)
    vi.advanceTimersByTime(90_000)
    clock.update(true)
    vi.advanceTimersByTime(44_999)
    expect(start).not.toHaveBeenCalled()
    clock.update(true)
    vi.advanceTimersByTime(1)
    expect(start).toHaveBeenCalledOnce()
    expect(sessionStorage.setItem).not.toHaveBeenCalled()
    clock.shown()
    clock.shown()
    expect(sessionStorage.setItem).toHaveBeenCalledOnce()
  })

  it('rolls below 12% and spaces further attempts by 120–240 seconds', () => {
    vi.mocked(Math.random).mockReturnValueOnce(.5).mockReturnValueOnce(.12)
      .mockReturnValueOnce(.5).mockReturnValueOnce(.1199)
    const start = vi.fn()
    createCameoClock(start).update(true)
    vi.advanceTimersByTime(67_500 + 180_000 - 1)
    expect(start).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(start).toHaveBeenCalledOnce()
  })

  it('skips the cameo after a refresh in the same tab', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => '1' })
    createCameoClock(vi.fn()).update(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the page guard across remounts even when storage is denied', () => {
    const denied = () => { throw new Error('blocked') }
    vi.stubGlobal('sessionStorage', { getItem: denied, setItem: denied })
    const start = vi.fn()
    const clock = createCameoClock(start)
    clock.update(true)
    vi.advanceTimersByTime(45_000)
    clock.shown()
    clock.dispose()
    createCameoClock(start).update(true)
    vi.advanceTimersByTime(300_000)
    expect(start).toHaveBeenCalledOnce()
  })

  it('does not run pending or new timers after disposal', () => {
    const clock = createCameoClock(vi.fn())
    clock.update(true)
    clock.dispose()
    clock.update(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})
