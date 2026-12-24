import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import looks from '@/data/nichika-outfits.json'
import { available, download, restoreOutfit, wear } from './outfits'

vi.mock('../welcome/actor.js', () => ({
  decodeTexture: async () => ({}),
  defaultLook: async () => ({}),
}))

const item = looks[1]!
const read = (url: string) => readFileSync('public' + url)
const payload = new Blob([new Uint8Array(read(item.url))])
afterEach(() => vi.unstubAllGlobals())

it('ships just one built-in outfit and self-contained, content-addressed alternatives', () => {
  expect(looks.filter(look => !look.url)).toEqual([looks[0]])
  expect(new Set(looks.map(look => look.id)).size).toBe(looks.length)
  for (const look of looks) {
    for (const path of [look.url, look.thumb].filter(Boolean)) {
      const data = read(path)
      const hash = createHash('sha256').update(data).digest('hex').slice(0, 20)
      expect(path).toContain('/assets/nichika/' + hash + '.')
    }
    if (!look.url) continue
    const bin = read(look.url)
    expect(bin.length).toBe(look.bytes)
    const end = 4 + bin.readUInt32LE(0)
    expect(bin.toString('ascii', end + 8, end + 12)).toBe('WEBP')
    const { model, atlas } = JSON.parse(gunzipSync(bin.subarray(4, end)).toString())
    expect(atlas).toBeTruthy()
    for (const motion of ['wait', 'smile1', 'smile3', 'think1', 'surp1', 'lip_smile']) {
      expect(model.animations[motion]).toBeTruthy()
    }
  }
})

it('restores locally without a fetch, including when the browser evicted the package', async () => {
  const match = vi.fn().mockResolvedValueOnce(new Response(payload)).mockResolvedValue(undefined)
  vi.stubGlobal('caches', { open: async () => ({ match }) })
  const network = vi.fn()
  vi.stubGlobal('fetch', network)
  const { signal } = new AbortController()
  expect((await restoreOutfit(item.id, signal))?.atlas).toBeTruthy()
  expect(await restoreOutfit(item.id, signal)).toBeUndefined()
  expect(await restoreOutfit('no-such-id', signal)).toBeUndefined()
  expect(network).not.toHaveBeenCalled()
})

it('supports ephemeral dressing if cache access is denied and rejects incomplete data', async () => {
  vi.stubGlobal('caches', { open: async () => { throw Error('disabled') } })
  const fetch = vi.fn().mockResolvedValueOnce(new Response(payload)).mockResolvedValueOnce(new Response('bad'))
  vi.stubGlobal('fetch', fetch)
  const { signal } = new AbortController()
  const apply = vi.fn()
  const progress = vi.fn()
  expect((await available(looks)).size).toBe(0)
  expect(await wear(item, signal, progress, apply)).toBe(false)
  expect(progress).toHaveBeenCalledWith(99)
  await expect(wear(item, signal, progress, apply)).rejects.toThrow('Incomplete')
  expect(apply).toHaveBeenCalledOnce()
})

it('does not apply a superseded request even when the fetch completes', async () => {
  const job = new AbortController()
  vi.stubGlobal('fetch', async () => new Response(payload))
  const load = download(item, job.signal, vi.fn())
  job.abort()
  await expect(load).rejects.toThrow()
})
