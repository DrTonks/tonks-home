import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import looks from '@/data/nichika-outfits.json'
import { armTiming } from './actor'

it('respects each bundled outfit’s own sleeve timing and its one-arm relays', () => {
  const timings = new Set<number>()
  for (const look of looks) {
    const bin = look.url && readFileSync('public' + look.url)
    const model = bin
      ? JSON.parse(gunzipSync(bin.subarray(4, 4 + bin.readUInt32LE(0))).toString()).model
      : JSON.parse(readFileSync('public/assets/welcome/stand.json', 'utf8'))
    const hash = model.skeleton.hash.replace(/[^a-zA-Z0-9]/g, '_')
    const pack = JSON.parse(gunzipSync(readFileSync('src/assets/nichika-motions/' + hash + '.bin')).toString())
    const clips = { ...model.animations, ...pack }
    for (const name of ['smile1', 'think1', 'surp1', 'smile3', 'think2', 'touch', 'shy1', 'surp2', 'sad1']) {
      const clip = clips[name]
      const key = clip.events.find((e: {name: string}) => e.name === 'relay').string
      const { first, last, settled } = armTiming(clip)
      expect(first, look.id).toBeLessThan(last)
      expect(settled).toBeGreaterThan(last)
      timings.add(last)
      expect(armTiming(clips[key]).last, look.id).toBeGreaterThan(0)
    }
  }
  expect(timings.size).toBeGreaterThan(2)
})

it('ignores non-arm tracks and keeps the source animation intact', () => {
  const color = [{ color: 'ffffff00' }, { time: .77, color: 'ffffffff' }]
  const clip = { slots: { hand_R_up: { color }, cheek: { color: [...color, { time: 6, color: 'ffffff00' }] } } }
  const before = JSON.stringify(clip)
  expect(armTiming(clip)).toEqual({ first: 0, last: .77, settled: .89 })
  expect(JSON.stringify(clip)).toBe(before)
})
