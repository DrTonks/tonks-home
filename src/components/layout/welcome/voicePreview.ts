import { createVoiceOutput } from './voiceOutput'
import { sampleMouth } from '@/lib/lip-sync'

// Production uses content-hashed MP3s and inlines the small 24 Hz mouth tracks.
const files: Record<string, string> = import.meta.env.WELCOME_CLIPS

function mayPrefetch() {
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !document.hidden && !network?.saveData && !network?.effectiveType?.includes('2g')
}

function requestClip(name: string, priority: 'low' | 'auto') {
  const controller = new AbortController()
  const load = async (suffix: string) => {
    const path = name + suffix
    const url = import.meta.env.DEV ? '/src/assets/welcome-voice/' + path : files[path]
    if (!url) throw new Error('Missing welcome recording')
    const response = await fetch(url, { credentials: 'omit', signal: controller.signal, priority })
    if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
      throw new Error('Missing welcome recording')
    return response
  }
  // Don't let a stalled prefetch hold up the line or its fallback indefinitely.
  const timeout = setTimeout(() => controller.abort(), 6000)
  const clip = {
    name, controller, complete: false,
    audio: load('.mp3').then(r => r.blob()).catch(() => undefined).finally(() => clearTimeout(timeout)),
    frames: undefined as Uint8Array | undefined,
  }
  void clip.audio.then(blob => { clip.complete = !!blob })
  // Missing or late lip data must never delay audio playback.
  void load('.bin').then(r => r.arrayBuffer()).then(bytes => {
    clip.frames = new Uint8Array(bytes)
  }).catch(() => {})
  return clip
}

type Clip = ReturnType<typeof requestClip>

export function createWelcomeVoice(events: {
  muted?: (value: boolean) => void
  playback?: (active: boolean) => void
  ended?: () => void
} = {}) {
  const output = createVoiceOutput(syncPlayback, () => {
    if (!url) setMuted(true)
  })
  // Fallback for missing Web Audio, unsupported decoding or blocked contexts.
  const media = new Audio()
  let ahead: Clip | undefined
  let current: Clip | undefined
  let url = ''
  let mediaStarted = false
  let mediaRequest = 0
  let finished = true
  let muted = true
  let disposed = false
  let active = false

  // Keep actual output separate from a line that is still loading or decoding.
  function syncPlayback() {
    const playing = !finished && !muted && !document.hidden &&
      (url ? mediaStarted && !media.paused : output.running())
    if (active === playing) return
    active = playing
    events.playback?.(active)
  }

  function setMuted(value: boolean) {
    if (disposed || muted === value) return
    muted = value
    if (muted && ahead && !ahead.complete) {
      ahead.controller.abort()
      ahead = undefined
    }
    // Only the speaker button may opt in. Keep the playhead for this line.
    visibility()
    events.muted?.(muted)
  }

  function finish(clip: Clip) {
    if (current !== clip || finished) return
    finished = true
    syncPlayback()
    events.ended?.()
  }

  function stop() {
    output.stop()
    current?.controller.abort()
    current = undefined
    finished = true
    mediaStarted = false
    syncPlayback()
    media.onplaying = media.onpause = media.onwaiting = media.onended = media.onerror = null
    if (url) {
      media.pause()
      media.removeAttribute('src')
      media.load()
      URL.revokeObjectURL(url)
      url = ''
    }
  }

  function resume() {
    if (!current || finished || !url || !media.paused || muted || document.hidden) return
    const clip = current
    const request = ++mediaRequest
    void media.play().catch(error => {
      if (clip !== current || request !== mediaRequest || finished || muted) return
      if (error?.name === 'NotAllowedError') return setMuted(true)
      if (!document.hidden) finish(clip)
    })
  }

  function speak(name: string, following: () => string | undefined) {
    if (disposed) return
    stop()
    if (muted) return
    if (ahead && ahead.name !== name) {
      ahead.controller.abort()
      ahead = undefined
    }
    const prefetched = !!ahead
    const clip = ahead ?? requestClip(name, 'auto')
    current = clip
    ahead = undefined
    finished = false
    void clip.audio.then(async blob => {
      if (current !== clip) return
      if (!blob) {
        // Only a failed speculative request gets one retry at normal priority.
        if (prefetched && !document.hidden) return speak(name, following)
        return finish(clip)
      }
      const ended = () => finish(clip)
      // HTMLMediaElement fires playing again on every resume. Do not
      // re-request an already discarded prefetch after a mute toggle.
      let prefetchedNext = false
      const onPlayback = () => {
        if (current !== clip) return
        syncPlayback()
        if (muted || ahead || prefetchedNext || !mayPrefetch()) return
        const next = following()
        if (next) {
          prefetchedNext = true
          ahead = requestClip(next, 'low')
        }
      }
      const scheduled = await output.play(blob, clip.controller.signal, ended)
      if (current !== clip) return
      if (scheduled) return onPlayback()
      media.onended = media.onerror = ended
      media.onplaying = () => {
        if (current !== clip) return
        mediaStarted = true
        onPlayback()
      }
      media.onpause = media.onwaiting = () => {
        if (current !== clip) return
        mediaStarted = false
        syncPlayback()
      }
      url = URL.createObjectURL(blob)
      media.src = url
      resume()
    })
  }

  function time() {
    if (finished || muted) return
    if (url) return mediaStarted ? media.currentTime : undefined
    return output.time()
  }

  function visibility() {
    output.visibility(muted)
    if (muted || document.hidden) {
      ++mediaRequest
      mediaStarted = false
      media.pause()
    } else resume()
    syncPlayback()
  }

  return {
    speak, stop, time, visibility, setMuted,
    // Keep the farewell visible while its recording is still being prepared.
    playing: () => !muted && !finished,
    mouth() {
      // Without a recording the actor follows the typewriter.
      if (muted) return
      const seconds = time()
      if (seconds !== undefined && current?.frames) return sampleMouth(current.frames, seconds)
    },
    dispose() {
      disposed = true
      stop()
      output.dispose()
      ahead?.controller.abort()
      ahead = undefined
    },
  }
}
