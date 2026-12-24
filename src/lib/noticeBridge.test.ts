import { afterEach, expect, it, vi } from 'vitest'
import { seenOnPeer } from './noticeBridge'

function setup(url = 'https://tonks.top/') {
  vi.useFakeTimers()
  const mockWindow = Object.assign(new EventTarget(), {
    location: new URL(url),
    setTimeout,
  })
  const frame = {
    src: '', hidden: false, referrerPolicy: '',
    contentWindow: { postMessage: vi.fn() },
    remove: vi.fn(), onload: () => {},
  }
  const appendChild = vi.fn()
  Object.assign(mockWindow, { top: mockWindow })
  vi.stubGlobal('window', mockWindow)
  vi.stubGlobal('document', { body: { appendChild }, createElement: () => frame })
  function reply(origin: string, seen: unknown, source = frame.contentWindow) {
    const event = Object.assign(new Event('message'), {
      source, origin, data: { type: 'tonks:notice:seen', seen },
    })
    mockWindow.dispatchEvent(event)
  }
  return { frame, reply, appendChild }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([
  ['https://tonks.top', undefined, 'https://blog.tonks.top'],
  ['https://blog.tonks.top', undefined, 'https://tonks.top'],
  ['http://localhost:4401', undefined, 'http://localhost:4321'],
  ['http://127.0.0.1:4321', undefined, 'http://127.0.0.1:5173'],
  ['http://127.0.0.1:4321', '4401', 'http://127.0.0.1:4401'],
])('posts only the version to the configured peer from %s (home port %s)', async (url, port, origin) => {
  const { frame, reply, appendChild } = setup(url)
  const pending = seenOnPeer('1.5', port)
  expect(appendChild).toHaveBeenCalledWith(frame)
  expect(frame.src).toBe(origin + '/notice-bridge.html')
  expect(frame.hidden).toBe(true)
  expect(frame.referrerPolicy).toBe('no-referrer')
  frame.onload()
  expect(frame.contentWindow.postMessage).toHaveBeenCalledWith(
    { type: 'tonks:notice:check', version: '1.5' }, origin,
  )
  reply('https://other.tonks.top', true)
  reply(origin!, true, { postMessage: vi.fn() })
  reply(origin!, 'true')
  expect(frame.remove).not.toHaveBeenCalled()
  reply(origin!, true)
  expect(await pending).toBe(true)
  vi.advanceTimersByTime(5000)
  expect(frame.remove).toHaveBeenCalledOnce()
})

it('removes an unresponsive peer and falls back after a bounded delay', async () => {
  const { frame } = setup()
  const pending = seenOnPeer('1.5')
  vi.advanceTimersByTime(1400)
  expect(await pending).toBe(false)
  expect(frame.remove).toHaveBeenCalledOnce()
})

it('does not contact a peer from an unknown origin', async () => {
  const { appendChild } = setup('https://example.com/')
  expect(await seenOnPeer('1.5')).toBe(false)
  expect(appendChild).not.toHaveBeenCalled()
})
