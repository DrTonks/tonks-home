import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { panelSpeaker, usePanelFeedback } from './usePanelSpeaker'
import type { SpeechBubbleApi } from './useSpeechBubble'

function mount(kind: 'calendar' | 'memory' | 'help') {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    setTimeout, matchMedia: () => ({ matches: false }),
  }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }))
  const panel = shallowRef<HTMLElement | null>(null)
  const active = ref(true)
  const busy = ref(false)
  const moving = ref(false)
  const say = vi.fn(() => true)
  const hide = vi.fn()
  const revision = ref(0)
  const bubble = { visible: ref(false), revision, say, hide } as unknown as SpeechBubbleApi
  const animate = vi.fn()
  const scope = effectScope()
  const { saved, cancel } = scope.run(() => usePanelFeedback(kind, () => active.value))!
  panelSpeaker.value = {
    pet: 'live2d', bubble, busy: () => busy.value, repositioning: () => moving.value, panel: () => panel.value,
    figure: () => ({ animate } as unknown as HTMLElement),
  }
  const open = () => { panel.value = { dataset: { petPanel: kind } } as unknown as HTMLElement }
  open()
  return { scope, panel, open, active, saved, cancel, moving, busy, say, hide, revision, animate }
}

afterEach(() => {
  panelSpeaker.value = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('acknowledges an explicit local save once and leaves newer speech alone', async () => {
  const { scope, active, saved, panel, open, say, hide, revision, animate } = mount('calendar')
  try {
    await nextTick()
    await vi.advanceTimersByTimeAsync(1000)
    expect(say).not.toHaveBeenCalled()
    saved()
    await nextTick()
    await vi.advanceTimersByTimeAsync(700)
    expect(say).toHaveBeenCalledOnce()
    expect(animate).toHaveBeenCalledOnce()
    revision.value++
    panel.value = null
    await nextTick()
    expect(hide).not.toHaveBeenCalled()
    open()
    saved()
    await nextTick()
    await vi.advanceTimersByTimeAsync(900)
    expect(say).toHaveBeenCalledOnce()
    active.value = false
  } finally { scope.stop() }
})

it('skips a busy pet and cancels a pending response when editing resumes', async () => {
  const { scope, active, saved, busy, say } = mount('memory')
  try {
    busy.value = true
    saved()
    await nextTick()
    await vi.advanceTimersByTimeAsync(800)
    expect(say).not.toHaveBeenCalled()
    busy.value = false
    active.value = false
    await nextTick()
    active.value = true
    saved()
    await nextTick()
    active.value = false
    await vi.advanceTimersByTimeAsync(800)
    expect(say).not.toHaveBeenCalled()
  } finally { scope.stop() }
})

it('waits for a resized panel, but drops deleted and expired save cues', async () => {
  const { scope, saved, cancel, moving, busy, say, animate } = mount('memory')
  try {
    await nextTick()
    saved()
    await vi.advanceTimersByTimeAsync(500)
    cancel()
    await vi.advanceTimersByTimeAsync(400)
    expect(say).not.toHaveBeenCalled()
    moving.value = busy.value = true
    saved()
    await vi.advanceTimersByTimeAsync(3400)
    moving.value = busy.value = false
    await nextTick()
    expect(say).not.toHaveBeenCalled()
    cancel()
    await nextTick()
    moving.value = busy.value = true
    saved()
    await vi.advanceTimersByTimeAsync(1200)
    expect(say).not.toHaveBeenCalled()
    moving.value = busy.value = false
    await nextTick()
    expect(say).toHaveBeenCalledOnce()
    expect(animate).toHaveBeenCalledOnce()
  } finally { scope.stop() }
})

it('requires eight uninterrupted seconds in help and stops on input', async () => {
  const { scope, active, say, hide, animate } = mount('help')
  try {
    await nextTick()
    await vi.advanceTimersByTimeAsync(7000)
    active.value = false
    await nextTick()
    active.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(7999)
    expect(say).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(say).toHaveBeenCalledOnce()
    expect(animate).not.toHaveBeenCalled()
    active.value = false
    await nextTick()
    expect(hide).toHaveBeenCalledOnce()
  } finally { scope.stop() }
})
