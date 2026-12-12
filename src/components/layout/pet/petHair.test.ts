import { describe, expect, it } from 'vitest'
import { FRAMES, TURN_FRAME_PATH, W } from './state'
import { hairClip, turnHairPath } from './petHair'

function vertices(src: string, mirrored = false) {
  const clip = hairClip(src, mirrored)!
  // Skip the outside rectangle. Only the inner contours are reflected.
  const gaps = clip.slice(clip.indexOf('Z') + 1)
  return Array.from(gaps.matchAll(/[ML]([\d.]+) ([\d.]+)/g), ([, x, y]) => [Number(x), Number(y)])
}

describe('pet hair silhouette', () => {
  it('leaves idle and expressions alone and fits every singing pose', () => {
    for (const [key, src] of Object.entries(FRAMES)) {
      if (key.startsWith('singing-')) {
        const points = vertices(src)
        expect(points.some(([x]) => x < 30)).toBe(true)
        expect(points.some(([x]) => x > 100)).toBe(true)
        expect(points.every(([, y]) => y > 100 && y < 132)).toBe(true)
      } else {
        expect(hairClip(src, false)).toBeUndefined()
      }
    }
  })

  it('reflects openings with the pre-rendered left turn, keeping both at the same height', () => {
    const right = vertices(TURN_FRAME_PATH)
    const left = vertices(TURN_FRAME_PATH, true)
    expect(right.length).toBeGreaterThan(0)
    right.forEach(([x, y], i) => {
      expect(x + left[i][0]).toBeCloseTo(W, 1)
      expect(left[i][1]).toBe(y)
    })
    expect(turnHairPath().match(/M/g)).toHaveLength(4)
  })
})
