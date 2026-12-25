import { expect, it } from 'vitest'
import { musicNoteCues, inNoteCue } from './musicNoteCues'

function part(...windows: [number, number][]) {
  return { lines: windows.map(([time, end]) => ({ time, end, texts: ['歌词'] })), mouth: new Uint8Array() }
}

it('merges both singers, including overlaps, and shares the cooldown across the stage', () => {
  const duet = {
    nichika: part([8, 14], [19, 21], [42, 44], [80, 90]),
    priestess: part([9, 10], [13, 19], [31, 34], [43, 46], [50, 52]),
  }
  // Intro, skip a 10s break too close to the last cue, then one joint break.
  expect(musicNoteCues([], true, duet, 'nichika')).toEqual([1.25])
  expect(musicNoteCues([], true, duet, 'priestess')).toEqual([35.25])
})

it('does not mistake a backing vocal between lead lines for an instrumental break', () => {
  const duet = { nichika: part([0, 4]), priestess: part([14, 20]), harmony: part([7, 12]) }
  expect(musicNoteCues([], true, duet, 'nichika')).toEqual([])
})

it('ignores missing scores, short breaks and the outro, and limits pure music to one cue', () => {
  expect(musicNoteCues([], true, null, 'nichika')).toEqual([])
  const intro = musicNoteCues([], false, null, 'priestess')
  expect(intro).toEqual([1.25])
  expect(inNoteCue(intro, 1.24)).toBe(false)
  expect(inNoteCue(intro, 1.25)).toBe(true)
  expect(inNoteCue(intro, 3.65)).toBe(false)
  expect(musicNoteCues(part([2, 4], [10, 15]).lines, true, null, 'nichika')).toEqual([])
})
