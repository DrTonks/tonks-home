import { ref } from 'vue'

const key = 'nichika_daily_voice'
function read() {
  try { return localStorage.getItem(key) === 'on' } catch { return false }
}
export const dailyVoice = ref(read())

// Closing the voice channel in one tab also quiets other open tabs.
if (typeof window !== 'undefined') {
  const sync = (event: StorageEvent) => {
    if (event.key === key || event.key === null) dailyVoice.value = read()
  }
  window.addEventListener('storage', sync)
  import.meta.hot?.dispose(() => window.removeEventListener('storage', sync))
}

export function setDailyVoice(value: boolean) {
  dailyVoice.value = value
  try {
    if (value) localStorage.setItem(key, 'on')
    else localStorage.removeItem(key)
  } catch { /* Keep the choice in memory if storage is unavailable. */ }
}
