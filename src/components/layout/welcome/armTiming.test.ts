import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import looks from '@/data/nichika-outfits.json'
import { armTiming, softenArmClip } from './actor'

it('respects each bundled outfit’s own sleeve timing and its one-arm relays', () => {
  const timings = new Set<number>()
  for (const look of looks) {
    const bin = look.url && readFileSync('public' + look.url)
    const model = bin
      ? JSON.parse(gunzipSync(bin.subarray(4, 4 + bin.readUInt32LE(0))).toString()).model
      : JSON.parse(readFileSync('public/assets/welcome/stand.json', 'utf8'))
    const hash = model.skeleton.hash.replace(/[^a-zA-Z0-9]/g, '_')
    const pack = JSON.parse(gunzipSync(readFileSync('src/assets/nichika-motions/' + hash + '.bin')).toString())
    const clips = { ...pack, ...model.animations }
    const before = JSON.stringify(clips)
    let affected = 0
    for (const name of Object.keys(clips)) {
      const clip = clips[name]
      const display = softenArmClip(name, clip)
      if (display === clip) continue
      affected++
      expect(display.bones).toBe(clip.bones)
      expect(display.events).toBe(clip.events)
      for (const key of Object.keys(display.slots)) {
        if (clip.slots[key] === display.slots[key]) continue
        const keys = display.slots[key].color as { time?: number }[]
        const ordered = keys.every((k, i) => !i || (k.time ?? 0) > (keys[i - 1]!.time ?? 0))
        expect(ordered, [look.id, name, key].join('/')).toBe(true)
      }
    }
    expect(affected, look.id).toBeGreaterThan(0)
    expect(JSON.stringify(clips)).toBe(before)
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

it('softens only short arm fades and keeps a stepped hold until the switch window', () => {
  const fade = { color: [{ time: .2, color: 'ffffffff' }, { time: .24, color: 'ffffff00' }] }
  const hold = { color: [{ time: 0, color: 'ffffff00', curve: 'stepped' }, { time: .6, color: 'ffffffff' }] }
  const long = { color: [{ time: 0, color: 'ffffff00' }, { time: .3, color: 'ffffffff' }] }
  const tint = { color: [{ time: .2, color: 'ffeeffff' }, { time: .24, color: 'ffffff00' }] }
  const clip = { slots: { sleeve_L: fade, cheek: fade, hand_R: hold, arm_L: long, elbow_L: tint } }
  const { slots } = softenArmClip('arm_down_R2', clip)
  expect(slots.sleeve_L.color[0]!.time).toBeCloseTo(.17)
  expect(slots.sleeve_L.color[1]!.time).toBeCloseTo(.27)
  expect(slots.hand_R.color[0]).toEqual(hold.color[0])
  expect(slots.hand_R.color[1]!.time).toBeCloseTo(.55)
  expect(slots.hand_R.color[2]!.time).toBeCloseTo(.65)
  expect(slots.cheek).toBe(fade)
  expect(slots.arm_L).toBe(long)
  expect(slots.elbow_L).toBe(tint)
  expect(softenArmClip('face_smile1', clip)).toBe(clip)
})
