import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import { fallbackPose } from '../welcome/actor'
import { useNichikaFinish, useNichikaStage, useRepeatAside } from './useNichikaStage'
import type { LyricLine } from '@/lib/lrc'

describe('Nichika performance', () => {
  let scope: EffectScope
  beforeEach(() => {
    vi.useFakeTimers()
    scope = effectScope()
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  function start(strong?: boolean) {
    const track = ref<string | undefined>('a')
    const line = ref<LyricLine | null>({ time: 0, texts: ['intro'] })
    const glance = vi.fn()
    const pose = scope.run(() => useNichikaStage(() => track.value, line, () => strong, glance))!
    async function cue(ms: number, time: number | null) {
      vi.advanceTimersByTime(ms)
      line.value = time === null ? null : { time, texts: ['verse'] }
      await nextTick()
    }
    return { track, pose, glance, cue }
  }

  it.each([true, false, undefined])('varies repeated phrases at a constant intensity of %s', async strong => {
    const { pose, glance, cue } = start(strong)
    const seen = [pose.value]
    await cue(6000, 6)
    await cue(500, 6.5)
    expect(glance).toHaveBeenCalledTimes(1)
    expect(pose.value).toBe(seen[0])
    for (const time of [19, 32, 45]) {
      await cue(13000, time)
      expect(pose.value).not.toBe(seen.at(-1))
      seen.push(pose.value)
    }
    const choices = strong ? ['smile3', 'smile1', 'smile2'] : ['smile2', 'shy1', 'smile3']
    if (strong !== undefined) expect(new Set(seen)).toEqual(new Set(choices))
  })

  it('uses the base rig’s relaxed and one-hand poses if the optional clips are missing', () => {
    expect(fallbackPose('wait2', 'smile', true)).toBe('wait')
    expect(fallbackPose('wait3', 'smile', true)).toBe('think1')
    expect(fallbackPose('smile2', 'smile', true)).toBe('wait')
    expect(fallbackPose('shy1', 'smile', true)).toBe('think1')
    expect(fallbackPose('shy1', 'wait', true)).toBe('wait')
    expect(fallbackPose('smile2', 'smile', false)).toBe('smile1')
  })

  it('keeps the pose over a breath, varies a long break, then resumes on the very next lyric', async () => {
    const { pose, cue } = start(true)
    const initial = pose.value
    await cue(200, null)
    await cue(2500, 2.7)
    expect(pose.value).toBe(initial)
    await cue(300, null)
    vi.advanceTimersByTime(2600)
    expect(pose.value).toBe('wait2')
    vi.advanceTimersByTime(15000)
    expect(pose.value).toMatch(/^wait[134]$/)
    await cue(0, 21)
    expect(pose.value).toMatch(/^smile/)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels instrumental timers on pause, song change and unmount', async () => {
    const { track, pose, cue } = start(false)
    await cue(100, null)
    track.value = undefined
    await nextTick()
    expect(vi.getTimerCount()).toBe(0)
    track.value = 'second'
    await nextTick()
    vi.advanceTimersByTime(2000)
    track.value = 'third'
    await nextTick()
    vi.advanceTimersByTime(1000)
    expect(pose.value).toBe('smile3')
    vi.advanceTimersByTime(1700)
    expect(pose.value).toBe('wait2')
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('Nichika song endings', () => {
  let scope: EffectScope
  beforeEach(() => {
    vi.useFakeTimers()
    scope = effectScope()
  })
  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  it('waits for a real break in a repeated song, once per recording', async () => {
    const audio = Object.assign(new EventTarget(), { ended: false, paused: true, currentTime: 15 }) as HTMLAudioElement
    const stream = ref('a')
    const on = ref(true)
    const comment = vi.fn()
    scope.run(() => useRepeatAside(ref(audio), () => stream.value, () => on.value, () => true, comment))
    const play = async (active: boolean, ms = 1500) => {
      on.value = active
      await nextTick()
      vi.advanceTimersByTime(ms)
    }
    audio.dispatchEvent(new Event('ended'))
    await play(false)
    await play(true)
    audio.dispatchEvent(new Event('ended'))
    await play(false, 200)
    await play(true)
    expect(comment).not.toHaveBeenCalled()
    await play(false)
    expect(comment).toHaveBeenCalledOnce()
    await play(true)
    await play(false)
    stream.value = 'b'
    await play(true)
    await play(false)
    expect(comment).toHaveBeenCalledOnce()
  })

  function setup() {
    const audio = Object.assign(new EventTarget(), { ended: false }) as HTMLAudioElement
    const stream = ref('a')
    const on = ref(true)
    const line = ref<LyricLine | null>({ time: 10, texts: ['final line'] })
    const comment = vi.fn((stopped: boolean) => stopped ? undefined : 'thanks')
    const caption = scope.run(() => useNichikaFinish(
      ref(audio), () => stream.value, on, line, () => true, comment,
    ))!
    return { audio, stream, on, line, comment, caption }
  }

  it('borrows only the next intro and gives the first lyric priority', async () => {
    const { audio, stream, line, comment, caption } = setup()
    audio.dispatchEvent(new Event('ended'))
    stream.value = 'b'
    line.value = null
    await nextTick()
    vi.advanceTimersByTime(1100)
    expect(comment).toHaveBeenCalledWith(false)
    expect(caption.value).toBe('thanks')
    line.value = { time: 5, texts: ['next'] }
    await nextTick()
    expect(caption.value).toBe('')
  })

  it.each(['skip', 'pause', 'lyric'])('cancels the pending comment on %s', async action => {
    const { audio, stream, on, line, comment } = setup()
    audio.dispatchEvent(new Event('ended'))
    stream.value = 'b'
    line.value = null
    await nextTick()
    vi.advanceTimersByTime(500)
    if (action === 'skip') stream.value = 'c'
    if (action === 'pause') on.value = false
    if (action === 'lyric') line.value = { time: .5, texts: ['intro'] }
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(comment).not.toHaveBeenCalled()
  })

  it('lets a stopped playlist use a normal reply, but ignores skips after a repeat', async () => {
    const { audio, stream, on, line, comment } = setup()
    audio.dispatchEvent(new Event('ended'))
    vi.advanceTimersByTime(10)
    stream.value = 'b'
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(comment).not.toHaveBeenCalled()
    Object.assign(audio, { ended: true })
    audio.dispatchEvent(new Event('ended'))
    on.value = false
    line.value = null
    await nextTick()
    vi.advanceTimersByTime(1100)
    expect(comment).toHaveBeenCalledExactlyOnceWith(true)
  })
})
