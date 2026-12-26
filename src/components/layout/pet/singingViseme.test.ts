import { expect, it } from 'vitest'
import { MOUTH_FPS } from '@/lib/lip-sync'
import { createPhraseSampler, phraseShape } from './singingViseme'

it('recognises a small set of final vowels, ignoring punctuation and kana elongation', () => {
  for (const text of ['Talking to the MOON…', 'you ~♪ ', 'ムーン', 'ゆっくりと', '另一个我。'])
    expect(phraseShape(text)).toBe('round')
  for (const text of ['see ME!', 'キミー', '会いたい', '相信你'])
    expect(phraseShape(text)).toBe('wide')
  for (const text of ['a star', 'また会えるから', 'シャ～', '啊！'])
    expect(phraseShape(text)).toBe('open')
  for (const text of ['', '…', 'moonlight', 'afternoon', 'look at you now', '行', '漢字'])
    expect(phraseShape(text)).toBe('neutral')
})

const hz = MOUTH_FPS
it('selects the last sustained note, bridges a dip and ignores a stray peak after release', () => {
  const track = new Uint8Array(5 * hz).fill(180, 0, hz).fill(210, 2 * hz, 3 * hz)
  track[2.5 * hz] = 0
  track[4 * hz] = 255
  const at = createPhraseSampler(track, 0, 5, 'Talking to the moon')
  expect([.5, 1.9, 2, 2.5, 2.99, 3, 4].map(at))
    .toEqual(['neutral', 'neutral', 'round', 'round', 'round', 'neutral', 'neutral'])
  expect(at(2.3)).toBe('round') // Seeking backwards uses the same window.
  expect(track[2.5 * hz]).toBe(0)
})

it('never assigns a brief final syllable to the previous sustained one', () => {
  const track = new Uint8Array(3 * hz).fill(180, 0, hz).fill(210, 2 * hz, 2 * hz + 5)
  const at = createPhraseSampler(track, 0, 3, 'you')
  expect([.75, 2.1].map(at)).toEqual(['neutral', 'neutral'])
})

it('limits a continuous envelope to the tail of this line and honours the end time', () => {
  const track = new Uint8Array(9 * hz).fill(185)
  const at = createPhraseSampler(track, 2, 6, 'see')
  expect([1.9, 2, 4.5, 5, 6, 7].map(at)).toEqual(['neutral', 'neutral', 'neutral', 'wide', 'neutral', 'neutral'])
  const short = createPhraseSampler(track, 6, 7, '啊')
  expect([6, 6.7, 7].map(short)).toEqual(['neutral', 'open', 'neutral'])
})

it('keeps quiet, uncertain, empty and out-of-bounds input neutral', () => {
  const track = new Uint8Array(hz).fill(60)
  expect(createPhraseSampler(track, 0, 1, 'you')(.9)).toBe('neutral')
  track.fill(200)
  expect(createPhraseSampler(track, 0, 1, 'xyz')(.9)).toBe('neutral')
  expect(createPhraseSampler(new Uint8Array(), 0, 1, 'you')(.9)).toBe('neutral')
  for (const [start, end] of [[0, NaN], [Infinity, 1], [1, 0], [3, 9], [0, .2]] as const)
    expect(createPhraseSampler(track, start, end, 'you')(.9)).toBe('neutral')
})
