import type { Pose } from './phone/usePhone'

export type Framing = 'chat' | 'video' | 'cameo'
export function loadPortrait(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<{
  draw(view: Framing, face: Pose, level: number | undefined, dt: number): boolean
  dispose(): void
}>
