import { computed, onScopeDispose, ref } from 'vue'
import { defineStore } from 'pinia'
import type { CalendarEvent, EventType } from '@/api/calendar'
import { birthdayInYear, nextBirthday } from '@/lib/visitorBirthday'
import { usePetMemory } from '@/composables/usePetMemory'

const storageKey = 'visitor_calendar_v1'
const prefix = 'local:event:'
export const isLocalEvent = (id: string) => id.startsWith(prefix)

function readEvents(): CalendarEvent[] {
  const raw = localStorage.getItem(storageKey)
  if (!raw) return []
  const rows: unknown = JSON.parse(raw)
  if (!Array.isArray(rows)) throw new Error('Invalid calendar')
  return rows.filter((e) => typeof e?.id === 'string' && isLocalEvent(e.id) &&
    typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
    typeof e.name === 'string' && e.name.length <= 64 && ['work', 'personal', 'holiday'].includes(e.type))
}

// This store has no network dependency. Public calendar writes belong to useCalendarStore.
export const useVisitorCalendar = defineStore('visitorCalendar', () => {
  const memory = usePetMemory()
  const events = ref<CalendarEvent[]>([])
  const error = ref('')
  const name = computed(() => memory.getValue('user_name'))
  function sync() {
    try {
      events.value = readEvents()
      error.value = ''
    } catch {
      error.value = '无法读取本地事项，请检查浏览器存储。'
    }
  }
  function changed(e: StorageEvent) {
    if (e.key === storageKey || e.key === null) sync()
  }
  if (typeof window !== 'undefined') {
    sync()
    window.addEventListener('storage', changed)
    onScopeDispose(() => window.removeEventListener('storage', changed))
  }

  function update(id: string | null, data?: { date: string; name: string; type: EventType }) {
    if (id !== null && !isLocalEvent(id)) return false
    try {
      const rows = readEvents()
      if (id && !rows.some(row => row.id === id)) {
        events.value = rows
        error.value = '该事项已被删除。'
        return false
      }
      const next = rows.filter(row => row.id !== id)
      if (data) {
        const title = data.name.trim()
        if (!title || title.length > 64) return false
        next.push({ ...data, id: id ?? prefix + crypto.getRandomValues(new Uint32Array(4)).join('-'), name: title })
      }
      localStorage.setItem(storageKey, JSON.stringify(next))
      events.value = next
      error.value = ''
      return true
    } catch {
      error.value = '无法保存，请检查浏览器的本地存储权限和可用空间。'
      return false
    }
  }
  function forYear(year: number) {
    const birthday = birthdayInYear(memory.getBirthday(), year, name.value)
    return birthday ? [birthday, ...events.value] : events.value
  }
  function birthdayAfter(today: string) {
    return nextBirthday(memory.getBirthday(), today, name.value)
  }
  return { events, error, update, forYear, birthdayAfter }
})
