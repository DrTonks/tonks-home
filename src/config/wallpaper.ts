import { shallowReactive, type ObjectDirective } from 'vue'
import { getImageUrl, markImageFailed } from './cdn'
import { BACKGROUND_IMAGE_COUNT, DARK_BG_PATHS, LIGHT_BG_PATHS } from './backgroundImages'

export const PHONE_WALLPAPER = '/assets/ph-bg.jpg'

// Retain the actual image. A CSS url() can issue a second request even after
// preloading (e.g. when a proxy responds with Cache-Control: no-store).
const ready = shallowReactive(new Map<string, HTMLImageElement>())
const pending = new Map<string, Promise<void>>()

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.alt = ''
    img.draggable = false
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;-webkit-user-select:none;user-select:none'
    const timer = setTimeout(() => {
      img.removeAttribute('src')
      reject(new Error('wallpaper timeout'))
    }, 20_000)
    img.onload = async () => {
      try {
        await img.decode?.()
        resolve(img)
      } catch (error) { reject(error) }
      finally { clearTimeout(timer) }
    }
    img.onerror = () => {
      clearTimeout(timer)
      reject(new Error('wallpaper unavailable'))
    }
    img.src = url
  })
}

async function prepare(path: string) {
  const url = getImageUrl(path)
  try {
    ready.set(path, await load(url))
  } catch {
    if (url === path) return
    markImageFailed(path)
    try { ready.set(path, await load(path)) } catch { /* never publish an incomplete fallback */ }
  }
}

export function preloadWallpaper(path: string) {
  if (ready.has(path)) return Promise.resolve()
  const current = pending.get(path)
  if (current) return current
  const task = prepare(path).finally(() => pending.delete(path))
  pending.set(path, task)
  return task
}

export function wallpaper(path: string) {
  return ready.get(path)
}

// Only start a crossfade when either theme can render its two layers.
// A late or broken pair is skipped for this round, never shown mid-download.
export function nextWallpaper(current: number) {
  for (let step = 1; step < BACKGROUND_IMAGE_COUNT; step++) {
    const index = (current + step) % BACKGROUND_IMAGE_COUNT
    if (ready.has(LIGHT_BG_PATHS[index]) && ready.has(DARK_BG_PATHS[index])) return index
  }
  return current
}

function attach(el: HTMLElement, { value }: { value?: HTMLImageElement }) {
  if (value && value.parentNode !== el) el.replaceChildren(value)
}

export const vWallpaper: ObjectDirective<HTMLElement, HTMLImageElement | undefined> = {
  mounted: attach,
  updated: attach,
}
