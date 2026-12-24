/// <reference lib="es2022.intl" />
// String offsets keep surrogate pairs and combined emoji together.
// Use one timeline for the subtitle reveal and the silent lip cues.
const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : undefined

export function makeCues(text: string) {
  const letters = segmenter
    ? Array.from(segmenter.segment(text), item => item.segment)
    : Array.from(text)
  let time = 65, end = 0
  return letters.map(letter => {
    end += letter.length
    const pause = /[。！？，、….,!?~～\s「」]/.test(letter)
    const step = /[。！？!?\n]/.test(letter) ? 205
      : pause ? 100 : /[a-zA-Z0-9]/.test(letter) ? 36 : 57
    const cue = { time, end, pause }
    time += step
    return cue
  })
}
