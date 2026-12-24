import { computed, ref, watch, type ShallowRef } from 'vue'
import type { WelcomeActor } from '../welcome/actor'

// A missing preference opts in. Even the school uniform has an explicit ID
// when pinned, so existing choices survive upgrades and an empty browser cache.
const preferenceKey = 'nichika_outfit'
export const outfitCache = 'tonks-nichika-v1'

function readPin() {
  try { return localStorage.getItem(preferenceKey) || '' }
  catch { return '' }
}

export function wardrobeTime(now: Date) {
  const hour = now.getHours()
  const next = [6, 12, 18, 22, 24].find(boundary => boundary > hour)!
  const slot = hour < 6 || hour >= 22 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
  const end = new Date(now)
  end.setHours(next, 0, 0, 0)
  return { slot, until: end.getTime() } as const
}

// Don't even request the clothes catalog for a visitor who has never opened
// the wardrobe. All automatic changes, including restore, are cache-only.
async function cachedId(now: Date) {
  if (!await caches.has(outfitCache)) return ''
  const { available, catalog, pickForTime } = await import('./outfits')
  const items = await catalog()
  return pickForTime(items, await available(items), now)?.id || ''
}

export function useOutfitClock(actor: ShallowRef<WelcomeActor | undefined>, blocked: () => boolean) {
  const pinned = ref(readPin())
  const automatic = computed(() => !pinned.value)
  const current = ref('')
  let checkedUntil = 0
  function pin(id: string) {
    pinned.value = id
    checkedUntil = 0
    try {
      if (id) localStorage.setItem(preferenceKey, id)
      else localStorage.removeItem(preferenceKey)
    } catch { /* Browsing without persistent preferences. */ }
  }

  async function resolve(signal: AbortSignal, alreadyWorn = '') {
    const now = new Date()
    const id = pinned.value || await cachedId(now).catch(() => '')
    signal.throwIfAborted()
    if (id && id !== alreadyWorn) {
      const look = await import('./outfits').then(m => m.restoreOutfit(id, signal)).catch(() => undefined)
      signal.throwIfAborted()
      if (look) return { id, look, until: wardrobeTime(now).until }
    }
    return { id: alreadyWorn, look: undefined, until: wardrobeTime(now).until }
  }

  async function restore(signal: AbortSignal) {
    const result = await resolve(signal)
    current.value = result.id
    checkedUntil = result.until
    return result.look
  }

  // Wait for a quiet moment. No polling and no wardrobe changes partway
  // through a song, phone call, dialog, manual drag or an outfit download.
  watch(() => automatic.value && actor.value && !blocked() ? actor.value : null, (model, _, cleanup) => {
    if (!model) return
    const target = model
    const job = new AbortController()
    let timer = 0
    cleanup(() => {
      job.abort()
      clearTimeout(timer)
    })
    async function check() {
      if (Date.now() >= checkedUntil) {
        try {
          const { id, look, until } = await resolve(job.signal, current.value)
          if (job.signal.aborted || blocked() || !automatic.value || actor.value !== model) return
          if (look) target.change(look)
          current.value = id
          checkedUntil = until
        } catch {
          if (job.signal.aborted) return
          checkedUntil = wardrobeTime(new Date()).until
        }
      }
      timer = window.setTimeout(check, Math.max(50, checkedUntil - Date.now()))
    }
    void check()
  })
  return { current, automatic, pin, restore }
}
