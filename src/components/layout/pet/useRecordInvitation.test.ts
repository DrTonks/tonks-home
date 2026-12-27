import { effectScope, nextTick, reactive, ref, shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useRecordInvitation } from './useRecordInvitation'

function mount() {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }))
  let changed: () => void
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { changed = callback }
    observe() {}
    disconnect() {}
  })

  const panel = shallowRef<HTMLElement | null>(null)
  const music = reactive({ firstAlternateTitle: 'Eclipse' as string | undefined, nichikaSource: null as string | null, isPlaying: false })
  const busy = ref(false)
  const visible = ref(false)
  const revision = ref(0)
  const say = vi.fn(() => {
    visible.value = true
    revision.value++
    return true
  })
  const hide = vi.fn(() => {
    visible.value = false
    revision.value++
  })
  const scope = effectScope()
  const inviting = scope.run(() => useRecordInvitation({
    music, bubble: { visible, revision, say, hide }, panel: () => panel.value, busy: () => busy.value,
  }))!
  const open = async (kind = 'records') => {
    panel.value = Object.assign(new EventTarget(), { dataset: { petPanel: kind }, isConnected: true }) as unknown as HTMLElement
    await nextTick()
  }
  const returning = () => {
    delete panel.value!.dataset.petPanel
    changed()
  }
  return { scope, panel, music, busy, visible, revision, say, hide, open, returning, inviting }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('waits for the deck, offers a real title only once, and yields to playback', async () => {
  const { scope, open, panel, say, hide, music } = mount()
  try {
    music.firstAlternateTitle = undefined
    await open()
    await vi.advanceTimersByTimeAsync(2000)
    expect(say).not.toHaveBeenCalled()
    await open()
    await vi.advanceTimersByTimeAsync(900)
    music.firstAlternateTitle = '另一首'
    expect(say).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(700)
    expect(say).toHaveBeenCalledWith('《另一首》……我也唱了一版。要听听看吗？', false, true)
    expect(music.isPlaying).toBe(false)
    music.isPlaying = true
    await nextTick()
    expect(hide).toHaveBeenCalledOnce()
    panel.value = null
    music.isPlaying = false
    await open()
    await vi.advanceTimersByTimeAsync(2000)
    expect(say).toHaveBeenCalledOnce()
  } finally { scope.stop() }
})

it('ignores other panels, busy pets and existing speech', async () => {
  const { scope, open, say, busy, visible } = mount()
  try {
    await open('diary')
    await vi.advanceTimersByTimeAsync(2000)
    busy.value = true
    await open()
    busy.value = false
    await vi.advanceTimersByTimeAsync(2000)
    visible.value = true
    await open()
    visible.value = false
    await vi.advanceTimersByTimeAsync(2000)
    expect(say).not.toHaveBeenCalled()
  } finally { scope.stop() }
})

it.each(['blur', 'hidden', 'search', 'return', 'play', 'unmount'])(
  'never re-arms a pending invitation after %s', async reason => {
    const { scope, open, panel, say, music, returning } = mount()
    try {
      await open()
      if (reason === 'blur') window.dispatchEvent(new Event('blur'))
      if (reason === 'hidden') document.dispatchEvent(new Event('visibilitychange'))
      if (reason === 'search') panel.value!.dispatchEvent(new Event('input'))
      if (reason === 'return') returning()
      if (reason === 'unmount') scope.stop()
      if (reason === 'play') {
        music.isPlaying = true
        await nextTick()
        music.isPlaying = false
      }
      await vi.advanceTimersByTimeAsync(2000)
      expect(say).not.toHaveBeenCalled()
    } finally { scope.stop() }
  },
)

it('does not count another singer as having heard Nichika', async () => {
  const { scope, open, say, music } = mount()
  try {
    music.isPlaying = true
    await nextTick()
    music.isPlaying = false
    await open()
    await vi.advanceTimersByTimeAsync(2000)
    expect(say).toHaveBeenCalledOnce()
  } finally { scope.stop() }
})

it('skips an already selected or previously played alternate', async () => {
  const { scope, open, say, music } = mount()
  try {
    music.nichikaSource = 'alternate'
    await open()
    await vi.advanceTimersByTimeAsync(2000)
    music.isPlaying = true
    await nextTick()
    music.isPlaying = false
    music.nichikaSource = null
    await open()
    await vi.advanceTimersByTimeAsync(2000)
    expect(say).not.toHaveBeenCalled()
  } finally { scope.stop() }
})

it.each([true, false])('drops only the invitation on return (newer speech %s)', async newer => {
  const { scope, open, returning, revision, hide, say, inviting } = mount()
  try {
    await open()
    await vi.advanceTimersByTimeAsync(2000)
    expect(say).toHaveBeenCalledOnce()
    expect(inviting.value).toBe(true)
    if (newer) revision.value++
    returning()
    await nextTick()
    expect(inviting.value).toBe(!newer)
    expect(hide).toHaveBeenCalledTimes(newer ? 0 : 1)
  } finally { scope.stop() }
})

it('withdraws a library invitation when its recording is removed', async () => {
  const { open, scope, visible, music } = mount()
  try {
    await open()
    await vi.advanceTimersByTimeAsync(1600)
    expect(visible.value).toBe(true)
    music.firstAlternateTitle = undefined
    await nextTick()
    expect(visible.value).toBe(false)
  } finally { scope.stop() }
})
