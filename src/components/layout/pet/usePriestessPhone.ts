import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useAdminStore } from '@/stores/admin'
import { useCallInvitations } from './phone/useCallInvitations'
import { usePetEnvStore } from '@/stores/petEnv'
import type { Occasion } from './phone/occasions'
import type { Mode } from './phone/usePhone'

export function usePriestessPhone(options: {
  busy: () => boolean
  birthday: () => boolean
  failed: () => void
}) {
  const admin = useAdminStore()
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
  const invitations = useCallInvitations({
    enabled: () => chatAllowed.value,
    phone,
    busy: () => env.dialogActive || env.isQuestionActive || env.petModal === 'nichika' ||
      env.nichikaInteracting || env.nichikaOnStage || options.busy(),
    birthday: options.birthday,
    open: occasion => { phone.value = { mode: 'incoming', occasion } },
    close,
  })
  function offered() {
    if (phone.value?.mode !== 'incoming') return
    visible.value = true
    invitations.offered()
  }
  watch(chatAllowed, enabled => { if (!enabled) close() })
  watch(() => admin.secret, close)

  return { canPresent: invitations.canPresent, allowed, chatAllowed, phone, visible, open, close, mounted, offered, PhoneScreen }
}
