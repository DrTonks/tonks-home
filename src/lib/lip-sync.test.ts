import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestMouthTrack, sampleMouth } from './lip-sync'

const song = { filename: '歌 #1.mp3', title: 'Test', artist: 'Test', hasLipSync: false }
const track = () => new Response(Uint8Array.of(0, 255), {
  headers: { 'Content-Type': 'application/octet-stream' },
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('offline mouth tracks', () => {
  it('samples at 24 Hz independently of the screen clock, including seeks and the end', () => {
    const data = Uint8Array.of(0, 255, 0)
    expect(sampleMouth(data, 1/24)).toBe(1)
    expect(sampleMouth(data, 1/48)).toBe(0.5)
    for (const t of [-1, NaN, 3/24, 2000]) expect(sampleMouth(data, t)).toBe(0)
  })

  it('retries an upload while it is processing but cancels on track change', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(track())
    vi.stubGlobal('fetch', fetch)
    const ready = vi.fn()
    const cancel = requestMouthTrack(song, ready)
    await vi.advanceTimersByTimeAsync(1500)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(ready).toHaveBeenCalledWith(Uint8Array.of(0,255))
    cancel()
    fetch.mockResolvedValue(track())
    requestMouthTrack({ ...song, lipSyncVersion: 'v1' }, ready)()
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetch.mock.calls[2]?.[0]).toBe('/music/lipsync/%E6%AD%8C%20%231.mp3?v=v1')
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('ignores an HTML fallback from an old server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('html')))
    const ready = vi.fn()
    const stop = requestMouthTrack(song, ready)
    await new Promise(resolve => setTimeout(resolve, 0))
    stop()
    expect(ready).not.toHaveBeenCalled()
  })
})
