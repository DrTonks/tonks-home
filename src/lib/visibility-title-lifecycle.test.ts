import { afterEach, expect, it, vi } from 'vitest'
import { AWAY_PAGE_TITLE, installVisibilityTitle } from './visibility-title'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('keeps route changes, restores on expiry, freeze and pagehide, and re-arms on pageshow', () => {
  vi.useFakeTimers()
  const win = Object.assign(new EventTarget(), { clearTimeout, setTimeout })
  const doc = Object.assign(new EventTarget(), { title: 'home', hidden: false })
  let mutation: () => void = () => {}
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', win)
  vi.stubGlobal('MutationObserver', class {
    constructor(callback: () => void) { mutation = callback }
    observe() {}
    disconnect() {}
  })
  const hide = (hidden: boolean) => {
    doc.hidden = hidden
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  installVisibilityTitle()
  hide(true)
  expect(doc.title).toBe(AWAY_PAGE_TITLE)
  vi.advanceTimersByTime(11000)
  doc.title = 'second page'
  mutation()
  expect(doc.title).toBe(AWAY_PAGE_TITLE)
  vi.advanceTimersByTime(1000)
  mutation()
  expect(doc.title).toBe('second page')
  hide(false)
  hide(true)
  doc.dispatchEvent(new Event('freeze'))
  expect(doc.title).toBe('second page')
  hide(false)
  win.dispatchEvent(new Event('pagehide'))
  hide(true)
  expect(doc.title).toBe('second page')
  hide(false)
  win.dispatchEvent(new Event('pageshow'))
  hide(true)
  expect(doc.title).toBe(AWAY_PAGE_TITLE)
  win.dispatchEvent(new Event('pagehide'))
  expect(doc.title).toBe('second page')
  expect(vi.getTimerCount()).toBe(0)
})
