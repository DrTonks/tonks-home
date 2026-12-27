import { onBeforeUnmount, watch, type Ref } from 'vue'
import { useMusicStore } from '@/stores/music'

// Media Session support varies per action, even on browsers with native audio controls.
export function useMusicSession(audio: Ref<HTMLAudioElement | null>, seek: (seconds: number) => void) {
  const store = useMusicStore()
  let session: MediaSession | undefined
  const registered: MediaSessionAction[] = []

  function currentAudio() {
    const el = audio.value
    if (!el || !store.currentStreamUrl || el.getAttribute('src') !== store.currentStreamUrl ||
        (el.currentSrc && el.currentSrc !== el.src)) return
    return el
  }

  function syncPosition() {
    if (!session) return
    const el = currentAudio()
    try {
      if (!el || el.error || !el.readyState || !Number.isFinite(el.duration) || el.duration <= 0) {
        session.setPositionState?.()
        return
      }
      session.setPositionState?.({
        duration: el.duration,
        position: Math.min(el.duration, Math.max(0, el.currentTime)),
        playbackRate: el.playbackRate,
      })
    } catch { /* Native time controls remain available when position reporting is unsupported. */ }
  }

  function refresh() {
    if (!session) return
    const el = currentAudio()
    if (!store.currentStreamUrl || el?.error) return clear()
    const song = store.currentSong
    if (song && typeof MediaMetadata !== 'undefined') {
      try {
        session.metadata = new MediaMetadata({
          title: song.title,
          artist: song.artist + (store.currentAiCover ? ' · AI' : ''),
          artwork: store.currentCover ? [{ src: new URL(store.currentCover, document.baseURI).href }] : [],
        })
      } catch { /* Native controls can still be used. */ }
    }
    syncState()
  }

  function syncState() {
    if (!session) return
    const el = currentAudio()
    session.playbackState = el && !el.paused && !el.ended && !el.error ? 'playing' : 'paused'
    syncPosition()
  }

  function register(action: MediaSessionAction, handler: MediaSessionActionHandler) {
    if (!session) return
    try {
      session.setActionHandler(action, details => {
        if (!session || !store.currentStreamUrl) return
        if (store.phoneActive) {
          if (action === 'pause') {
            // The audio element may still be pausing as the call takes focus.
            store.cancelResume = true
            store.isPlaying = false
          }
          return
        }
        handler(details)
      })
      registered.push(action)
    } catch { /* Unsupported hardware key. */ }
  }

  function seekTo(seconds: number | undefined, relative = false) {
    const el = currentAudio()
    if (!el?.readyState || !Number.isFinite(el.duration) || el.duration <= 0 ||
        seconds === undefined || !Number.isFinite(seconds)) return
    seek(Math.min(el.duration, Math.max(0, (relative ? el.currentTime : 0) + seconds)))
    syncPosition()
  }

  // Wait for actual playback. Selecting an idle track must not claim the lock screen.
  function playing() {
    const el = currentAudio()
    if (!el || el.paused || el.ended || el.error || store.phoneActive) return
    if (session) return syncState()
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return
    session = navigator.mediaSession
    register('play', () => { store.isPlaying = true })
    register('pause', () => { store.isPlaying = false })
    register('nexttrack', () => store.next())
    register('previoustrack', () => store.prev())
    register('seekto', event => seekTo(event.seekTime))
    register('seekbackward', event => seekTo(-(event.seekOffset ?? 10), true))
    register('seekforward', event => seekTo(event.seekOffset ?? 10, true))
    refresh()
  }

  function clear() {
    if (!session) return
    for (const action of registered.splice(0)) {
      try { session.setActionHandler(action, null) } catch { /* Best effort during teardown. */ }
    }
    session.metadata = null
    session.playbackState = 'none'
    try { session.setPositionState?.() } catch { /* Optional API. */ }
    session = undefined
  }

  watch(() => [store.currentStreamUrl, store.currentSong?.title, store.currentSong?.artist,
    store.currentAiCover, store.currentCover], refresh, { flush: 'post' })
  onBeforeUnmount(clear)
  return { currentAudio, playing, syncState, syncPosition, clear }
}
