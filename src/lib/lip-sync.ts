import { MOUTH_FPS, performancesFor } from './performances'
import type { MusicFile } from '@/api/music'

// One normalized unsigned byte per 1/24 second. Sample the media clock rather
// than counting frames so that seek, repeat, buffering and hidden tabs stay synced.
export { MOUTH_FPS }
export function sampleMouth(frames: Uint8Array, seconds: number) {
  const position = seconds * MOUTH_FPS
  if (!Number.isFinite(position) || position < 0 || position >= frames.length) return 0
  const i = Math.floor(position)
  const from = frames[i]!
  const to = frames[i + 1] ?? 0
  return (from + (to - from) * (position - i)) / 255
}

// Each sing/track change owns its request. Only retry during the short window
// after a new upload, without blocking the player or retaining a stale response.
export function requestMouthTrack(song: MusicFile, ready: (data: Uint8Array) => void) {
  const path = '/music/lipsync/' + encodeURIComponent(song.filename)
  const version = song.lipSyncVersion
  const take = performancesFor(song.filename).find(item => item.mouthUrl === version)
  const url = take?.mouthUrl ?? (version ? path + '?v=' + encodeURIComponent(version) : path)
  const controller = new AbortController()
  const delays = !version && song.hasLipSync === false ? [1500, 4000, 9000, 45000] : []
  let timer: ReturnType<typeof setTimeout> | undefined
  async function load() {
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
      const response = await fetch(url, { credentials: 'omit', signal: controller.signal })
      if (response.status === 404 && delays.length && !controller.signal.aborted) {
        timer = setTimeout(load, delays.shift())
        return
      }
      if (!response.ok || !response.headers.get('content-type')?.startsWith('application/octet-stream')) return
      const data = new Uint8Array(await response.arrayBuffer())
      if (!controller.signal.aborted && data.length) ready(data)
    } catch {
      // Track not generated yet, offline or interrupted. Keep the lyric fallback.
    } finally {
      clearTimeout(timeout)
    }
  }
  void load()
  return () => {
    clearTimeout(timer)
    controller.abort()
  }
}
