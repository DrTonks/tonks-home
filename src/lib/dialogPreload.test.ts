import { effectScope } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createDialogModule } from './dialogPreload'

const mouse = { pointerType: 'mouse', buttons: 0 } as PointerEvent
function focus(visible: boolean) {
  return {
    currentTarget: { matches: (selector: string) => visible && selector === ':focus-visible' },
  } as unknown as FocusEvent
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', { hidden: false })
  vi.stubGlobal('navigator', { onLine: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup() {
  const scope = effectScope()
  const importer = vi.fn(async () => 'component')
  const dialog = createDialogModule(importer)
  const events = scope.run(dialog.useTriggerEvents)!
  return { scope, importer, dialog, events }
}

it('waits for mouse dwell, then shares one import with other triggers and the first open', async () => {
  const { scope, importer, dialog, events } = setup()
  const second = scope.run(dialog.useTriggerEvents)!
  events.pointerenter(mouse)
  vi.advanceTimersByTime(100)
  expect(importer).not.toHaveBeenCalled()
  vi.advanceTimersByTime(20)
  expect(importer).toHaveBeenCalledOnce()
  second.focus(focus(true))
  await expect(dialog.load()).resolves.toBe('component')
  events.pointerenter(mouse)
  vi.runAllTimers()
  expect(importer).toHaveBeenCalledOnce()
  scope.stop()
})

it('skips touch, pen, dragging, and focus from a pointer', () => {
  const { scope, importer, events } = setup()
  events.pointerenter({ ...mouse, pointerType: 'touch' })
  events.pointerenter({ ...mouse, pointerType: 'pen' })
  events.pointerenter({ ...mouse, buttons: 1 })
  events.focus(focus(false))
  vi.runAllTimers()
  expect(importer).not.toHaveBeenCalled()
  scope.stop()
})

it.each(['pointerleave', 'pointercancel', 'pointerdown', 'unmount'] as const)(
  'cancels a pending hover on %s',
  (reason) => {
    const { scope, importer, events } = setup()
    events.pointerenter(mouse)
    vi.advanceTimersByTime(80)
    if (reason === 'unmount') scope.stop()
    else events[reason]()
    vi.runAllTimers()
    expect(importer).not.toHaveBeenCalled()
    scope.stop()
  },
)

it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])(
  'avoids preloading on %o without blocking explicit opens',
  async (connection) => {
    vi.stubGlobal('navigator', { connection })
    const { scope, importer, dialog, events } = setup()
    events.pointerenter(mouse)
    vi.runAllTimers()
    events.focus(focus(true))
    expect(importer).not.toHaveBeenCalled()
    await expect(dialog.load()).resolves.toBe('component')
    scope.stop()
  },
)

it('rechecks page visibility and connectivity after the delay', () => {
  const { scope, importer, events } = setup()
  events.pointerenter(mouse)
  vi.stubGlobal('document', { hidden: true })
  vi.runAllTimers()
  vi.stubGlobal('document', { hidden: false })
  events.pointerenter(mouse)
  vi.stubGlobal('navigator', { onLine: false })
  vi.runAllTimers()
  expect(importer).not.toHaveBeenCalled()
  scope.stop()
})

it('preloads on keyboard focus and lets an open retry a failed import', async () => {
  const { scope, importer, dialog, events } = setup()
  importer.mockRejectedValueOnce(new Error('offline'))
  events.focus(focus(true))
  expect(importer).toHaveBeenCalledOnce()
  await vi.runAllTimersAsync()
  await expect(dialog.load()).resolves.toBe('component')
  expect(importer).toHaveBeenCalledTimes(2)
  scope.stop()
})
