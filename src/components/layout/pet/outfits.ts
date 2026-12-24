// Only this module reads the local outfit preference. No visitor data leaves
// the browser. Versioned URLs avoid reusing an old rig with a newer texture.
import { decodeTexture, defaultLook, type ActorLook } from '../welcome/actor.js'

export type Outfit = {
  id: string
  name: string
  category: string
  thumb: string
  url: string
  bytes: number
}

const cacheName = 'tonks-nichika-v1'
export async function catalog(): Promise<Outfit[]> {
  return (await import('@/data/nichika-outfits.json')).default
}

async function localCache() {
  try { return await caches.open(cacheName) }
  catch { return undefined }
}

export async function available(items: Outfit[]) {
  const cache = await localCache()
  const urls = new Set(items.map(item => item.url))
  const saved = new Set<string>()
  if (cache) {
    for (const request of await cache.keys().catch(() => [])) {
      const path = new URL(request.url).pathname
      if (urls.has(path)) saved.add(path)
      else void cache.delete(request).catch(() => {})
    }
  }
  return saved
}

export async function download(item: Outfit, signal: AbortSignal, report: (pct: number) => void) {
  const response = await fetch(item.url, { signal, credentials: 'omit' })
  if (!response.ok || !response.body) throw Error('Outfit unavailable')
  const reader = response.body.getReader()
  const bytes = new Uint8Array(item.bytes)
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      signal.throwIfAborted()
      bytes.set(value, size)
      size += value.length
      report(Math.min(99, Math.floor(100 * size / item.bytes)))
    }
  } finally {
    reader.releaseLock()
  }
  if (size !== item.bytes) throw Error('Incomplete outfit')
  return new Blob([bytes])
}

export async function unpack(data: Blob): Promise<ActorLook> {
  // scripts/prepare-outfits.mjs writes a 4-byte little-endian length,
  // a gzipped skeleton and atlas, followed by a lossless WebP texture.
  const n = new DataView(await data.slice(0, 4).arrayBuffer()).getUint32(0, true)
  if (!n || 4 + n >= data.size) throw Error('Invalid costume header')
  const stream = data.slice(4, 4 + n).stream().pipeThrough(new DecompressionStream('gzip'))
  const [{ model, atlas }, image] = await Promise.all([
    new Response(stream).json(), decodeTexture(data.slice(n + 4, data.size, 'image/webp')),
  ])
  if (!model?.animations?.wait || !atlas) throw Error('Incomplete costume data')
  return { model, atlas, image }
}

// A normal visit may only restore a fully cached choice. Eviction, private
// browsing or a changed package must never cause an implicit download.
export async function restoreOutfit(id: string, signal: AbortSignal) {
  const item = (await catalog()).find(row => row.id === id)
  if (!item?.url) return
  const cache = await localCache()
  const cached = await cache?.match(item.url)
  if (!cached) return
  signal.throwIfAborted()
  try {
    const data = await cached.blob()
    if (data.size !== item.bytes) throw Error('Invalid cached size')
    return await unpack(data)
  } catch {
    await cache?.delete(item.url).catch(() => {})
  }
}

export async function wear(item: Outfit, signal: AbortSignal, report: (pct: number) => void,
  apply: (look: ActorLook) => void) {
  if (!item.url) {
    const look = await defaultLook(signal)
    signal.throwIfAborted()
    apply(look)
    return true
  }
  const cache = await localCache()
  const cached = await cache?.match(item.url).catch(() => undefined)
  const data = cached ? await cached.blob() : await download(item, signal, report)
  signal.throwIfAborted()
  let look
  try {
    look = await unpack(data)
  } catch (error) {
    if (cached) await cache?.delete(item.url).catch(() => {})
    throw error
  }
  signal.throwIfAborted()
  apply(look)
  if (cached) return true
  if (!cache) return false
  try {
    await cache.put(item.url, new Response(data))
    return true
  } catch { return false }
}
