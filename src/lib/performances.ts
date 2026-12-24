import type { MusicFile } from '@/api/music'

export interface Performance {
  readonly upload?: MusicFile
  readonly isAiCover: boolean
  readonly id: string
  readonly artist: string
  readonly audioUrl: string
  readonly coverUrl?: string
  readonly mouthUrl?: string
}

// Only registered, time-aligned mixes can reuse the original LRC and timeline.
// Never use a title match or accept an alternate media URL from API metadata.
const catalogue = new Map<string, readonly Performance[]>([
  ['ECLIPSE_4a41e344.mp3', [{
    id: 'nichika',
    isAiCover: true,
    artist: '七草日花',
    audioUrl: '/assets/performances/eclipse-nichika-a943e2d6c63f.mp3',
    coverUrl: '/assets/performances/nichika-stage.jpg',
    mouthUrl: '/assets/performances/eclipse-nichika-a943e2d6c63f.bin',
  }]],
  ['xiaoban_de7cfddb.mp3', [{
    id: 'nichika',
    isAiCover: true,
    artist: '七草日花',
    audioUrl: '/assets/performances/xiaoban-nichika-69d9d3f9d762.mp3',
    coverUrl: '/assets/performances/nichika-stage.jpg',
    mouthUrl: '/assets/performances/xiaoban-nichika-69d9d3f9d762.bin',
  }]],
])

export function performancesFor(filename: string): readonly Performance[] {
  return catalogue.get(filename) ?? []
}

export function isUploadedAiCover(song: { filename: string; isAiCover?: boolean }): boolean {
  // 单车 predates the upload checkbox. Explicit metadata always wins.
  return song.isAiCover ?? (song.filename === '-_b3b6a9cd.mp3')
}
