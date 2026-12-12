import { computed } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CDN_BASE, getImageUrl, markImageFailed, preloadSiteImage, wasPreloaded } from './cdn'

describe('wallpaper preloads', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', class {
      src = ''
      onload = null
      onerror = null
    })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('keeps successful desktop preloads on the CDN', () => {
    const done = vi.fn()
    const image = preloadSiteImage('/assets/lightbg/l1.png', done)
    expect(wasPreloaded('/assets/lightbg/l1.png')).toBe(true)
    expect(wasPreloaded('/assets/darkbg/d1.png')).toBe(false)
    expect(image.src).toBe(`${CDN_BASE}/l1.webp`)
    image.onload?.(new Event('load'))
    expect(done).toHaveBeenCalledOnce()
    expect(getImageUrl('/assets/lightbg/l1.png')).toBe(image.src)
    expect(getImageUrl('/assets/ph-bg.jpg')).toBe('/assets/ph-bg.jpg')
  })

  it('updates both themes for the shared third wallpaper without affecting other URLs', () => {
    const light = '/assets/lightbg/l3.png'
    const dark = '/assets/darkbg/d3.png'
    const darkUrl = computed(() => getImageUrl(dark))
    const image = preloadSiteImage(light)
    expect(darkUrl.value).toBe(`${CDN_BASE}/l3-d3.webp`)
    expect(image.src).toBe(darkUrl.value)
    image.onerror?.(new Event('error'))
    expect(image.src).toBe(light)
    expect(getImageUrl(light)).toBe(light)
    expect(darkUrl.value).toBe(dark)
    expect(preloadSiteImage(dark).src).toBe(dark)
    expect(getImageUrl('/assets/darkbg/d4.png')).toBe(`${CDN_BASE}/d4.webp`)
  })

  it('isolates avatar failures from the desktop wallpaper carousel', () => {
    const avatar = computed(() => getImageUrl('/assets/avatar.gif'))
    expect(avatar.value).toBe(`${CDN_BASE}/avatar.gif`)
    markImageFailed('/assets/avatar.gif')
    expect(avatar.value).toBe('/assets/avatar.gif')
    expect(getImageUrl('/assets/darkbg/d1.png')).toBe(`${CDN_BASE}/d1.webp`)
  })

  it('settles once even if the local retry also fails', () => {
    const done = vi.fn()
    const image = preloadSiteImage('/assets/lightbg/l2.png', done)
    image.onerror?.(new Event('error'))
    expect(done).not.toHaveBeenCalled()
    expect(image.src).toBe('/assets/lightbg/l2.png')
    image.onerror?.(new Event('error'))
    expect(done).toHaveBeenCalledOnce()
    expect(image.onerror).toBeNull()
    expect(image.onload).toBeNull()
  })
})
