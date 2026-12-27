import { computed, onMounted, watch, type Ref } from 'vue'
import { useAdminStore } from '@/stores/admin'
import { useMusicStore } from '@/stores/music'
import type { Occasion } from './occasions'
import type { Mode } from './usePhone'

const blocked = () => document.hidden || !document.hasFocus() || !!document.querySelector(
  'dialog[open], [data-home-dialog], .notebook-overlay, [role="dialog"][data-state="open"], ' +
  'input:focus, textarea:focus, [contenteditable]:focus',
)
const today = () => new Date().toDateString()

// Both residents use the same timing and history. Only the final presentation
// consumes today's invitation. A denied ticket must never start a retry loop.
export function useCallInvitations(options: {
  enabled: () => boolean
  phone: Ref<{ mode: Mode; occasion: Occasion } | undefined>
  busy: () => boolean
  birthday: () => boolean
  open: (event: Occasion) => void
  close: () => void
}) {
  const admin = useAdminStore()
  const music = useMusicStore()
  const credentials = () => options.enabled() && admin.isLoggedIn ? admin.secret : ''
  const occupied = computed(() => music.isPlaying || options.busy())
  const recordings = computed(() => ({
    songs: music.songs.map(s => s.filename),
    versions: music.songs.flatMap(s => music.performancesFor(s.filename)
      // A remaster of a bundled singer may replace the URL without adding a take.
      .map(take => take.upload?.filename ?? `bundled:${s.filename}:${take.id}`)),
  }))
  let calendar: typeof import('./occasions') | undefined
  let tried = ''
  let retried = ''
  let pending = false
  let release: (() => void) | undefined
  function upcoming() {
    return calendar?.checkOccasion({ ...recordings.value, birthday: options.birthday() })
  }
  function finish() {
    pending = false
    release?.()
    release = undefined
  }
  function defer() {
    if (pending && retried !== tried) {
      retried = tried
      tried = ''
    }
  }
  function canPresent() {
    if (!pending || !credentials() || tried !== today()) return false
    if (occupied.value || blocked()) {
      defer()
      return false
    }
    // Re-read storage after the grant, including on browsers without Web Locks.
    return upcoming() === options.phone.value?.occasion
  }
  function offered() {
    const request = options.phone.value
    if (request?.mode === 'incoming') calendar?.markOffered(request.occasion)
    finish()
  }

  onMounted(() => watch(credentials, (secret, _, cleanup) => {
    if (!secret) return
    let stopped = false
    let deferred = false
    let timer = 0
    let midnight = 0
    function schedule() {
      clearTimeout(timer)
      deferred = false
      if (stopped || options.phone.value || document.hidden || !document.hasFocus() ||
        !upcoming() || tried === today()) return
      if (occupied.value) {
        deferred = true
        return
      }
      timer = window.setTimeout(() => {
        if (occupied.value || blocked()) {
          deferred = true
          return
        }
        const locks = window.navigator?.locks
        if (!locks) return void invite()
        // Hold only through the async ticket check, never an entire call.
        void locks.request('tonks-home-invitation', { ifAvailable: true }, lock =>
          lock ? invite() : schedule()).catch(() => { /* stay quiet if denied */ })
      }, 12_000)
    }
    function invite() {
      if (stopped || !credentials() || options.phone.value || tried === today()) return
      if (occupied.value || blocked()) {
        deferred = true
        return
      }
      const event = upcoming()
      if (!event) return
      options.open(event)
      if (!options.phone.value) return
      tried = today()
      pending = true
      return new Promise<void>(resolve => { release = resolve })
    }
    function resume() {
      if (deferred) schedule()
    }
    function interrupt() {
      if (!pending) return
      defer()
      options.close()
    }
    function refresh() {
      if (document.hidden || !document.hasFocus() || tried !== today()) interrupt()
      schedule()
      clearTimeout(midnight)
      const next = new Date()
      next.setHours(24, 0, 0, 0)
      midnight = window.setTimeout(refresh, Math.max(1, next.getTime() - Date.now()))
    }
    const stopRecords = watch([recordings, options.birthday], schedule)
    const stopBusy = watch(occupied, busy => {
      if (!busy) return resume()
      if (pending) interrupt()
      else schedule()
    })
    const stopPhone = watch(options.phone, request => {
      if (!request) finish()
      schedule()
    })
    window.addEventListener('focus', refresh)
    window.addEventListener('blur', interrupt)
    document.addEventListener('visibilitychange', refresh)
    document.addEventListener('focusout', resume)
    document.addEventListener('close', resume, true)
    cleanup(() => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(midnight)
      stopRecords()
      stopBusy()
      stopPhone()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('blur', interrupt)
      document.removeEventListener('visibilitychange', refresh)
      document.removeEventListener('focusout', resume)
      document.removeEventListener('close', resume, true)
      if (pending) options.close()
      finish()
    })
    void import('./occasions').then(module => {
      if (stopped) return
      calendar = module
      refresh()
    }).catch(() => { /* A stale optional chunk must not block the desktop. */ })
  }, { immediate: true }))

  return { canPresent, offered }
}
