import { FRAMES, H, TURN_FRAME_PATH, W } from './state'

// Negative space between the two locks in idle.png. Use source pixels
// so that the same contours follow the moving hair and the static poses.
type Outline = [number, number][]
type Hair = { height: number; gaps: Outline[] }

function contour(x: number, y: number, points: Outline): Outline {
  return points.map(([dx, dy]) => [x + dx, y + dy])
}

function left(x: number, y: number): Outline[] {
  return [
    contour(x, y, [[0, 1], [1, 0], [4, 0], [4, 10], [3, 12], [0, 11]]),
    contour(x, y, [
      [3, 14], [8, 15], [8, 17], [12, 19], [12, 26],
      [8, 26], [8, 23], [4, 22],
    ]),
  ]
}

function right(x: number, y: number): Outline {
  return contour(x, y, [
    [0, 0], [4, 0], [4, 5], [1, 6], [1, 9], [-4, 13],
    [-7, 13], [-7, 9], [-3, 6], [-3, 4], [0, 4],
  ])
}

const masks: Record<string, Hair> = {
  [TURN_FRAME_PATH]: { height: 228, gaps: [...left(17, 123), right(128, 131)] },
  [FRAMES['singing-1']]: { height: 227, gaps: [...left(17, 124), right(128, 133)] },
  // The raised hand covers the bottom of the opening on the right.
  [FRAMES['singing-2']]: {
    height: 226,
    gaps: [...left(18, 123), [[133, 127], [137, 127], [137, 134], [135, 136], [133, 132]]],
  },
  [FRAMES['singing-3']]: { height: 228, gaps: [...left(18, 126), right(130, 135)] },
  [FRAMES['singing-4']]: { height: 226, gaps: [...left(17, 122), right(128, 132)] },
}

function path(mask: Hair, width: number, height: number, mirror: boolean) {
  // Static frames use object-fit: contain. Preserve the narrow gutters
  // caused by the different PNG heights when converting into CSS pixels.
  const scale = Math.min(width / 150, height / mask.height)
  function point([x, y]: [number, number]) {
    const px = width / 2 + (mirror ? 75 - x : x - 75) * scale
    const py = height / 2 + (y - mask.height / 2) * scale
    return px.toFixed(2) + ' ' + py.toFixed(2)
  }
  return `M0 0H${width}V${height}H0Z` +
    mask.gaps.map(gap => 'M' + gap.map(point).join('L') + 'Z').join('')
}

export function hairClip(src: string, mirror: boolean) {
  const mask = masks[src]
  return mask ? `path(evenodd, "${path(mask, W, H, mirror)}")` : undefined
}

export function turnHairPath() {
  const mask = masks[TURN_FRAME_PATH]
  return path(mask, 150, mask.height, false)
}
