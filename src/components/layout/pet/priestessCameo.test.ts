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

  it('offers a 10% early arrival once, without recording a failed render as a visit', () => {
    const start = vi.fn()
    vi.mocked(Math.random).mockReturnValueOnce(.099).mockReturnValueOnce(.5)
    const clock = createCameoClock(start, true)
    clock.update(true)
    vi.advanceTimersByTime(5499)
    expect(start).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(start).toHaveBeenCalledOnce()
    expect(sessionStorage.setItem).not.toHaveBeenCalledWith('tonks:priestess:portrait-shown', '1')
  })

  it('does not repeat the entrance roll on remount after a miss', () => {
    const start = vi.fn()
    vi.mocked(Math.random).mockReturnValueOnce(.1)
    const clock = createCameoClock(start, true)
    clock.update(true)
    vi.advanceTimersByTime(8000)
    clock.dispose()
    createCameoClock(start, true).update(true)
    vi.advanceTimersByTime(44999)
    expect(start).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(start).toHaveBeenCalledOnce()
  })

  it('counts only active seconds and lets a visitor extend a goodbye', async () => {
    const { createVisitDuration } = await import('./priestessCameo')
    const visit = createVisitDuration()
    expect(visit.remaining).toBe(120)
    for (let i = 0; i < 115; i++) visit.tick()
    visit.extend()
    expect(visit.remaining).toBe(60)
    expect(visit.elapsed).toBe(115)
    for (let i = 0; i < 90; i++) visit.tick(true)
    expect(visit.elapsed).toBe(205)
    expect(visit.remaining).toBe(60)
    vi.mocked(Math.random).mockReturnValue(.9999)
    expect(createVisitDuration().remaining).toBe(300)
  })

  it('retains a winning roll across temporary blockers and remounts until its first frame', () => {
    const start = vi.fn()
    const clock = createCameoClock(start, true)
    clock.update(true)
    vi.advanceTimersByTime(3000)
    clock.update(false)
    clock.dispose()
    const next = createCameoClock(start, true)
    next.update(true)
    expect(start).toHaveBeenCalledTimes(2)
    next.failed()
    next.update(true)
    vi.advanceTimersByTime(300000)
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('varies the lines across encounters and responds to a second look at the case', async () => {
    const { cameoLines, meetingStage } = await import('./cameoLines')
    expect([1, 2, 4, 5, 9, 10, 100].map(meetingStage)).toEqual([0, 1, 1, 2, 2, 3, 3])
    const visit = cameoLines(2)
    expect(visit.arrival).not.toEqual(cameoLines(3).arrival)
    expect(visit.suitcase()).not.toEqual(visit.suitcase())
    expect(visit.idle()).not.toEqual(visit.idle())
    expect(visit.farewell()).not.toEqual(visit.farewell())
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
