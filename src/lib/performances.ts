export interface Performance {
  readonly id: string
  readonly artist: string
  readonly audioUrl: string
  readonly coverUrl: string
  readonly mouthUrl: string
}

// Only registered, time-aligned mixes can reuse the original LRC and timeline.
// Never use a title match or accept an alternate media URL from API metadata.
const catalogue = new Map<string, readonly Performance[]>([
  ['ECLIPSE_4a41e344.mp3', [{
    id: 'nichika',
    artist: '七草日花',
    audioUrl: '/assets/performances/eclipse-nichika-eb6d85d6500e.mp3',
    coverUrl: '/assets/performances/nichika-stage.jpg',
    mouthUrl: '/assets/performances/eclipse-nichika-eb6d85d6500e.bin',
  }]],
])

export function performancesFor(filename: string): readonly Performance[] {
  return catalogue.get(filename) ?? []
}
