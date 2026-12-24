import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import looks from '@/data/nichika-outfits.json'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import type { WelcomeActor } from '../welcome/actor'
import { useOutfitClock, wardrobeTime } from './useOutfitClock'
import { pickForTime, available, download, restoreOutfit, wear } from './outfits'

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

it('chooses only cached looks and handles local time boundaries, midnight and Christmas', () => {
  const names = ['蓝色制服', '午后茶会', '落日航线', '居家时光', '圣夜斗篷']
  const saved = new Set(looks.filter(item => names.includes(item.name)).map(item => item.url))
  function at(hour: number, day = 16, month = 7) {
    return new Date(2026, month - 1, day, hour, 0)
  }
  const pick = (time: Date) => pickForTime(looks, saved, time)?.name
  expect(pickForTime(looks, new Set(), at(8))).toBeUndefined()
  expect(pick(at(6))).toBe('蓝色制服')
  expect(pick(at(12))).toBe('午后茶会')
  expect(pick(at(18))).toBe('落日航线')
  expect(pick(at(22))).toBe('居家时光')
  expect(pick(at(5, 17))).toBe('居家时光')
  expect(pick(at(8, 24, 12))).toBe('圣夜斗篷')
  expect(wardrobeTime(at(5)).until).toBe(at(6).getTime())
  expect(wardrobeTime(at(6)).until).toBe(at(12).getTime())
  expect(wardrobeTime(at(23)).until).toBe(at(0, 17).getTime())
})

it('defers automatic changes during calls and never overrides a pin or downloads an outfit', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const scope = effectScope()
  try {
    const now = new Date(2026, 6, 16, 17, 59, 59)
    vi.setSystemTime(now)
    const tea = looks.find(item => item.name === '午后茶会')!
    const concert = looks.find(item => item.name === '落日航线')!
    const cache = {
      keys: async () => [tea, concert].map(item => ({ url: new URL(item.url, 'https://tonks.top').href })),
      match: async (path: string) => new Response(new Uint8Array(read(path))),
    }
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key), setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    })
    vi.stubGlobal('caches', { has: async () => true, open: async () => cache })
    vi.stubGlobal('window', { setTimeout })
    const network = vi.fn()
    vi.stubGlobal('fetch', network)
    const actor = shallowRef<WelcomeActor>()
    const onCall = ref(false)
    const clock = scope.run(() => useOutfitClock(actor, () => onCall.value))!
    const change = vi.fn()
    await clock.restore(new AbortController().signal)
    expect(clock.current.value).toBe(tea.id)
    actor.value = { change } as unknown as WelcomeActor
    await nextTick()
    onCall.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(2000)
    expect(change).not.toHaveBeenCalled()
    onCall.value = false
    await vi.waitFor(() => expect(change).toHaveBeenCalledOnce(), { timeout: 3000 })
    expect(clock.current.value).toBe(concert.id)
    clock.pin(concert.id)
    await nextTick()
    expect(stored.get('nichika_outfit')).toBe(concert.id)
    await vi.advanceTimersByTimeAsync(24 * 3600000 - 5000)
    expect(change).toHaveBeenCalledOnce()
    clock.pin('')
    await vi.waitFor(() => expect(clock.current.value).toBe(tea.id), { timeout: 3000 })
    expect(stored.has('nichika_outfit')).toBe(false)
    expect(network).not.toHaveBeenCalled()
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})
