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
let opening: Clip | undefined

export function primeWelcomeVoice() {
  if (mayPrefetch()) opening ??= requestClip('hello', 'low')
}

export function createWelcomeVoice() {
  const output = createVoiceOutput()
  // Fallback for missing Web Audio, unsupported decoding or blocked contexts.
  const media = new Audio()
  let ahead = opening
  opening = undefined
  let current: Clip | undefined
  let url = ''
  let mediaStarted = false
  let finished = true
  let muted = false
  let disposed = false

  function stop() {
    output.stop()
    current?.controller.abort()
    current = undefined
    finished = true
    mediaStarted = false
    media.onplaying = media.onended = media.onerror = null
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
    void media.play().catch(() => {
      if (clip === current && !muted && !document.hidden) finished = true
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
        finished = true
        return
      }
      const ended = () => { if (current === clip) finished = true }
      // HTMLMediaElement fires playing again on every resume. Do not
      // re-request an already discarded prefetch after a mute toggle.
      let prefetchedNext = false
      const prefetch = () => {
        if (current !== clip || muted || ahead || prefetchedNext || !mayPrefetch()) return
        const next = following()
        if (next) {
          prefetchedNext = true
          ahead = requestClip(next, 'low')
        }
      }
      const scheduled = await output.play(blob, clip.controller.signal, ended)
      if (current !== clip) return
      if (scheduled) return prefetch()
      media.onended = media.onerror = ended
      media.onplaying = () => {
        if (current !== clip) return
        mediaStarted = true
        prefetch()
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
    if (muted || document.hidden) media.pause()
    else resume()
  }

  return {
    speak, stop, time, visibility,
    warm() { if (!muted) output.warm() },
    playing: () => !muted && !finished,
    mouth() {
      // Explicit mute must not fall back to the text-only talking animation.
      if (muted) return 0
      const seconds = time()
      if (seconds !== undefined && current?.frames) return sampleMouth(current.frames, seconds)
    },
    setMuted(value: boolean) {
      if (disposed || muted === value) return
      muted = value
      if (muted && ahead && !ahead.complete) {
        ahead.controller.abort()
        ahead = undefined
      }
      // Keep the current position. Changing the page while muted drops the
      // old clip; the dialog can then restart the new line on demand.
      visibility()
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
