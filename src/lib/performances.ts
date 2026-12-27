import type { MusicFile } from '@/api/music'
import registered from './performance-catalogue.json'

// Sample rate shared by the per-track envelope and the part-specific score.
export const MOUTH_FPS = 24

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
declare const __PERFORMANCE_FRAMES__: Readonly<Record<string, number>>
const catalogue = new Map<string, readonly Performance[]>(Object.entries(registered))

export function performanceDuration(take: Performance) {
  if (take.upload) return take.upload.durationSeconds
  const count = take.mouthUrl && __PERFORMANCE_FRAMES__[take.mouthUrl]
  return count ? count / MOUTH_FPS : null
}

export function performancesFor(filename: string): readonly Performance[] {
  return catalogue.get(filename) ?? []
}

export function isUploadedAiCover(song: { filename: string; isAiCover?: boolean }): boolean {
  // 单车 predates the upload checkbox. Explicit metadata always wins.
  return song.isAiCover ?? (song.filename === '-_b3b6a9cd.mp3')
}
