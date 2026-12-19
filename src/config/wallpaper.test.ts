import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DARK_BG_PATHS, LIGHT_BG_PATHS } from './backgroundImages'

const images: ImageStub[] = []
class ImageStub {
  src = ''
  style = {}
  onload: (() => Promise<void>) | null = null
  onerror: (() => void) | null = null
  decode = vi.fn(async () => {})
  constructor() { images.push(this) }
}
beforeEach(() => {
  vi.resetModules()
  images.length = 0
  vi.stubGlobal('Image', ImageStub)
})
afterEach(() => { vi.unstubAllGlobals() })

it('publishes only decoded images and reuses the original element for subsequent mounts', async () => {
  const { wallpaper, preloadWallpaper, nextWallpaper } = await import('./wallpaper')
  const path = LIGHT_BG_PATHS[1]
  const first = preloadWallpaper(path)
  expect(preloadWallpaper(path)).toBe(first)
  expect(images).toHaveLength(1)
  const image = images[0]
  expect(image.style).toMatchObject({ cssText: expect.stringContaining('user-select:none') })
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  image.decode.mockReturnValue(pending)
  void image.onload!()
  expect(wallpaper(path)).toBeUndefined()
  release()
  await first
  expect(wallpaper(path)).toBe(image)
  await preloadWallpaper(path)
  expect(images).toHaveLength(1)
  expect(nextWallpaper(0)).toBe(0)
  const second = preloadWallpaper(DARK_BG_PATHS[1])
  await images[1].onload!()
  await second
  expect(nextWallpaper(0)).toBe(1)
})

it('waits for the local retry after decode failure and skips a broken pair', async () => {
  const { wallpaper, preloadWallpaper, nextWallpaper } = await import('./wallpaper')
  const path = DARK_BG_PATHS[2]
  const waiting = preloadWallpaper(path)
  images[0].decode.mockRejectedValue(new Error('corrupt'))
  await images[0].onload!()
  expect(images[1].src).toBe(path)
  expect(wallpaper(path)).toBeUndefined()
  await images[1].onload!()
  await waiting
  expect(wallpaper(path)).toBe(images[1])
  const other = preloadWallpaper(LIGHT_BG_PATHS[2])
  expect(images[2].src).toBe(LIGHT_BG_PATHS[2])
  images[2].onerror!()
  await other
  expect(nextWallpaper(1)).toBe(1)
  for (const path of [LIGHT_BG_PATHS[3], DARK_BG_PATHS[3]]) {
    const task = preloadWallpaper(path)
    await images.at(-1)!.onload!()
    await task
  }
  expect(nextWallpaper(1)).toBe(3)
})
