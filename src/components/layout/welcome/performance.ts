import type { Face, Lip } from './actor'
import type { HeadGesture } from './headMotion'
import type { lines } from './lines'

type Cue = typeof lines[number]['cue']
type Beat = { word: string; at: number; lip: Lip; face: Face; tilt?: HeadGesture }

// The first expression belongs to the pose. Later beats change only the
// face and mouth tracks. Seconds include the lead-in of the shipped MP3s.
const acting: Partial<Record<Cue, Beat[]>> = {
  hello: [
    { word: '', at: 0, lip: 'smile', face: 'excite' },
    { word: '画风', at: 4, lip: 'shy', face: 'shy' },
    { word: '不过', at: 7.59, lip: 'smile', face: 'wait' },
    { word: '嘿嘿', at: 12.29, lip: 'smile', face: 'smile2' },
    { word: '要我', at: 13.15, lip: 'smile', face: 'excite', tilt: 'curious' },
  ],
  tour: [
    { word: '', at: 0, lip: 'surp', face: 'surp' },
    { word: '可以在', at: 6.76, lip: 'smile', face: 'wait' },
    { word: '挺好玩', at: 13.76, lip: 'smile', face: 'excite', tilt: 'warm' },
  ],
  ai: [
    { word: '', at: 0, lip: 'wait', face: 'wait' },
    { word: '要是', at: 4.28, lip: 'wait', face: 'serious' },
    { word: '我可没', at: 10.45, lip: 'smile', face: 'shy', tilt: 'listen' },
  ],
  cookies: [
    { word: '', at: 0, lip: 'smile', face: 'excite' },
    { word: '用来', at: 5.83, lip: 'wait', face: 'wait' },
    { word: '呼…', at: 16.53, lip: 'shy', face: 'shy' },
    { word: '怎么样', at: 18.28, lip: 'smile', face: 'excite', tilt: 'curious' },
  ],
  declined: [
    { word: '', at: 0, lip: 'wait', face: 'wait' },
    { word: '逛得', at: 2.86, lip: 'smile', face: 'excite', tilt: 'warm' },
  ],
}

// Voice seconds for checking the forecast, the reply, and the final smile.
// The Irodori takes pause for different lengths before the last question.
const weatherTurns: Record<string, [number, number, number]> = {
  sun: [3.14, 9.89, 12.09],
  cloud: [3.68, 10.18, 12.37],
  rain: [3.37, 11.48, 13.47],
  snow: [3.06, 11.18, 13.33],
  cold: [3.17, 10.92, 13.31],
  hot: [3.08, 13.22, 15.42],
  other: [2.96, 8, 10.28],
  unavailable: [3.13, 5.48, 9.18],
}

export function expressions(cue: Cue, recording?: string): Beat[] {
  if (cue !== 'weather') return acting[cue] ?? []
  const unavailable = recording === 'unavailable'
  const [check, turn, smile] = weatherTurns[recording ?? ''] ?? weatherTurns.other!
  return [
    { word: '', at: 0, lip: 'smile', face: 'excite' },
    { word: '让我看看', at: check, lip: 'wait', face: 'serious', tilt: 'listen' },
    { word: unavailable ? '咦' : '我怎么知道', at: turn, lip: unavailable ? 'shy' : 'smile', face: 'shy' },
    { word: unavailable ? '拜托' : '嘿嘿', at: smile, lip: 'smile', face: 'excite', tilt: 'warm' },
  ]
}

export function expressionAt(beats: Beat[], visible: string, seconds?: number) {
  for (let i = beats.length - 1; i >= 0; i--) {
    const beat = beats[i]!
    if (seconds === undefined ? visible.includes(beat.word) : seconds >= beat.at) return beat
  }
}

// Silent readers follow the text. The guide uses a separate minimum cadence
// so revealing a whole line never fires all three effects in the same frame.
export function tourPhase(ms: number, seconds?: number) {
  const t = seconds ?? ms / 1000
  const [spin, cards, gesture]: [number, number, number] = seconds === undefined ? [.42, 1.57, 3.1] : [.86, 3.43, 10.24]
  if (t >= gesture) return 3
  if (t >= cards) return 2
  if (t >= spin) return 1
  return 0
}
