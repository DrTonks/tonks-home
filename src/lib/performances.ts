import type { MusicFile } from '@/api/music'

export const MOUTH_FPS = 24

export interface Performance {
  readonly upload: MusicFile
  readonly isAiCover: boolean
  readonly id: string
  readonly artist: string
  readonly audioUrl: string
  readonly coverUrl?: string
}

export function isUploadedAiCover(song: { filename: string; isAiCover?: boolean }): boolean {
  return song.isAiCover === true
}
