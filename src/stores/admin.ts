import { defineStore } from 'pinia'
import { ref, computed, onScopeDispose } from 'vue'
import { getAdminSecret, setAdminSecret, clearAdminSecret, verifyAdminSecret } from '@/api'

export const useAdminStore = defineStore('admin', () => {
  const secret = ref<string>(getAdminSecret())

  const isLoggedIn = computed(() => !!secret.value)

  // Drop private dialogs even if the session ended in another tab.
  if (typeof window !== 'undefined') {
    const sync = (event: StorageEvent) => {
      if (event.key === 'admin_secret' || event.key === null) secret.value = getAdminSecret()
    }
    window.addEventListener('storage', sync)
    onScopeDispose(() => window.removeEventListener('storage', sync))
  }

  /**
   * 校验密钥，只有后端确认有效时才保存并登录。
   * 返回 true=登录成功 / false=密钥错误；网络等请求异常会向上抛出，交由调用方提示。
   */
  async function login(s: string): Promise<boolean> {
    const ok = await verifyAdminSecret(s)
    if (ok) {
      setAdminSecret(s)
      secret.value = s
    }
    return ok
  }

  function logout() {
    clearAdminSecret()
    secret.value = ''
  }

  return { secret, isLoggedIn, login, logout }
})
