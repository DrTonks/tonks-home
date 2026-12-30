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
    { word: '画风', at: 3.8, lip: 'shy', face: 'shy' },
    { word: '不过', at: 7.7, lip: 'smile', face: 'wait' },
    { word: '嘿嘿', at: 11.86, lip: 'smile', face: 'smile2' },
    { word: '要我', at: 12.9, lip: 'smile', face: 'excite', tilt: 'curious' },
  ],
  tour: [
    { word: '', at: 0, lip: 'surp', face: 'surp' },
    { word: '可以在', at: 6.2, lip: 'smile', face: 'wait' },
    { word: '挺好玩', at: 12.6, lip: 'smile', face: 'excite', tilt: 'warm' },
  ],
  ai: [
    { word: '', at: 0, lip: 'wait', face: 'wait' },
    { word: '要是', at: 4.25, lip: 'wait', face: 'serious' },
    { word: '我可没', at: 9.9, lip: 'smile', face: 'shy', tilt: 'listen' },
  ],
  cookies: [
    { word: '', at: 0, lip: 'smile', face: 'excite' },
    { word: '用来', at: 4.6, lip: 'wait', face: 'wait' },
    { word: '呼…', at: 13.7, lip: 'shy', face: 'shy' },
    { word: '怎么样', at: 15.4, lip: 'smile', face: 'excite', tilt: 'curious' },
  ],
  declined: [
    { word: '', at: 0, lip: 'wait', face: 'wait' },
    { word: '逛得', at: 2.8, lip: 'smile', face: 'excite', tilt: 'warm' },
  ],
}

const weatherTurns: Record<string, number> = {
  sun: 8.8, rain: 9.4, snow: 9.9, cloud: 7.6, cold: 8.9, hot: 10.5, other: 6.85,
}

export function expressions(cue: Cue, recording?: string): Beat[] {
  if (cue !== 'weather') return acting[cue] ?? []
  const unavailable = recording === 'unavailable'
  return [
    { word: '', at: 0, lip: 'smile', face: 'excite' },
    { word: '让我看看', at: 2.6, lip: 'wait', face: 'serious', tilt: 'listen' },
    unavailable
      ? { word: '咦', at: 4.55, lip: 'shy', face: 'shy' }
      : { word: '我怎么知道', at: weatherTurns[recording ?? ''] ?? 8, lip: 'smile', face: 'shy' },
    { word: unavailable ? '拜托' : '嘿嘿', at: unavailable ? 7.6 : (weatherTurns[recording ?? ''] ?? 8) + 1.55,
      lip: 'smile', face: 'excite', tilt: 'warm' },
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
  const [spin, cards, gesture]: [number, number, number] = seconds === undefined ? [.42, 1.57, 3.1] : [.8, 1.95, 9.38]
  if (t >= gesture) return 3
  if (t >= cards) return 2
  if (t >= spin) return 1
  return 0
}
