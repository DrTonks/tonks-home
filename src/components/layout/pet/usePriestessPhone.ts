import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useAdminStore } from '@/stores/admin'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import type { Occasion } from './phone/occasions'
import type { Mode } from './phone/usePhone'

export function usePriestessPhone(options: {
  busy: () => boolean
  birthday: () => boolean
  failed: () => void
}) {
  const admin = useAdminStore()
  const music = useMusicStore()
  const env = usePetEnvStore()
  const chatAllowed = computed(() => import.meta.env.VITE_NICHIKA_CONNECT !== 'false' &&
    env.activePetType === 'static' && !env.isCollapsing)
  const allowed = computed(() => chatAllowed.value && admin.isLoggedIn)
  const phone = ref<{ mode: Mode; occasion: Occasion }>()
  const visible = ref(false)
  watch(phone, (request, _, cleanup) => {
    if (!request) return
    env.petModal = 'priestess'
    cleanup(() => { if (env.petModal === 'priestess') env.petModal = undefined })
  }, { flush: 'sync' })
  const PhoneScreen = defineAsyncComponent({
    loader: () => import('./phone/PhoneScreen.vue'),
    onError(_error, _retry, fail) {
      if (phone.value && phone.value.mode !== 'incoming') options.failed()
      close()
      fail()
    },
  })
  function open(mode: 'chat' | 'dial') {
    if (!chatAllowed.value || (mode !== 'chat' && !allowed.value) || phone.value ||
        env.dialogActive || env.petModal || env.isQuestionActive || env.nichikaInteracting) return
    phone.value = { mode, occasion: 'outgoing' }
  }
  function close() {
    phone.value = undefined
    visible.value = false
  }
  function mounted() {
    // Incoming screens mount before the grant returns and may never be shown.
    if (phone.value && phone.value.mode !== 'incoming') visible.value = true
  }
  let occasions: typeof import('./phone/occasions') | undefined
  function offered() {
    if (phone.value?.mode !== 'incoming') return
    visible.value = true
    occasions?.markOffered(phone.value.occasion)
  }

  watch(chatAllowed, enabled => { if (!enabled) close() })

  // Keep the invitation history shared with Nichika. A failed grant stays
  // unconsumed, but must not repeatedly retry during this visit.
  let triedToday = ''
  onMounted(() => watch(() => allowed.value ? admin.secret : '', (secret, _, cleanup) => {
    close()
    if (!secret) return
    let stopped = false
    let timer = 0
    let deferred = false
    const occupied = computed(() => music.isPlaying || env.dialogActive || env.isQuestionActive ||
      env.petModal === 'nichika' || env.nichikaInteracting || env.nichikaOnStage || options.busy())
    const songs = computed(() => music.songs.map(s => s.filename))
    function upcoming() {
      return occasions?.checkOccasion({ songs: songs.value, birthday: options.birthday() })
    }
    function schedule() {
      clearTimeout(timer)
      timer = 0
      deferred = false
      if (stopped || phone.value || music.isPlaying || document.hidden || !document.hasFocus() ||
        triedToday === new Date().toDateString() || !upcoming()) return
      timer = window.setTimeout(() => {
        timer = 0
        if (occupied.value) {
          deferred = true
          return
        }
        if (stopped || !allowed.value || phone.value || document.hidden ||
          !document.hasFocus() || document.querySelector(
            'dialog[open], [data-home-dialog], .notebook-overlay, [role="dialog"][data-state="open"], ' +
            'input:focus, textarea:focus, [contenteditable]:focus',
          )) return
        const occasion = upcoming()
        if (!occasion) return
        triedToday = new Date().toDateString()
        phone.value = { mode: 'incoming', occasion }
      }, 12_000)
    }
    const stopSongs = watch([songs, () => music.isPlaying], schedule)
    const stopBusy = watch(occupied, busy => {
      if (busy && phone.value?.mode === 'incoming' && !visible.value) close()
      // Don't read/write invitation history after every ordinary desktop action.
      if (!busy && deferred) schedule()
    })
    const stopPhone = watch(phone, schedule)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    cleanup(() => {
      stopped = true
      clearTimeout(timer)
      stopSongs()
      stopBusy()
      stopPhone()
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
    })
    void import('./phone/occasions').then(module => {
      if (stopped) return
      occasions = module
      schedule()
    }).catch(() => { /* A stale optional chunk must not block the desktop. */ })
  }, { immediate: true }))

  return { allowed, chatAllowed, phone, visible, open, close, mounted, offered, PhoneScreen }
}
