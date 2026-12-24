import { fitCanvas } from './usePetPlacement'

// The hit area excludes the transparent canvas margins. Screen coordinates
// always refer to the bottom edge, even while the panel is animating.
export function nichikaLayout(width: number, height: number, horizontal: number, panel: number) {
  // The status card ends at 42/45vh. In tall narrow windows, leave its
  // refresh control clear by fitting the head either beside or below it.
  const compact = width <= 1200
  const cardWidth = compact ? 207 : Math.min(280, Math.max(220, width * .18))
  const gap = width * (compact ? .44 : .4) - cardWidth
  const beside = (gap + 12) / .33
  const below = compact ? height * .58 + 82 : height * .55 + 100
  // Keep the hit area anchored to the viewport. The last 4% of the standing
  // portrait extends below the screen so the cropped legs end cleanly.
  const h = Math.round(Math.min(height * .87, width * .95, 960, Math.max(beside, below)) * .885)
  const w = Math.round(h * 1.04 * .37)
  const right = horizontal >= .5
  const room = (width - panel) / 2
  const x = horizontal * (width - w)
  const margin = Math.max(0, room - w - 16)
  const move = panel > 0 && x < width - room + 12 && x + w > room - 12
  const fit = move ? fitCanvas(width, panel, w + 12) : { scale: 1, interactive: true }
  return {
    w, h, y: height - h,
    x: move ? right ? width - w - margin : margin : x,
    origin: right ? 'right' : 'left',
    ...fit,
  }
}

// Use the resident's scale. Reserve space for a bilingual lyric (up to
// three lines per language) so changing lines never resizes the canvas.
export function guestHeight(width: number, height: number, panel: number) {
  const resident = nichikaLayout(width, height, 0, 0)
  const room = (width - panel) / 2
  const besidePanel = Math.max(235, (room - 10) * 2.45)
  const belowLyrics = Math.max(height * .56, height - 160)
  return Math.min(resident.h, belowLyrics, besidePanel)
}

export function guestLayout(width: number, height: number, horizontal: number, panel: number) {
  const h = guestHeight(width, height, panel)
  const w = Math.round(h * 1.04 * .37)
  const right = horizontal >= .5
  const x = horizontal * (width - w)
  const room = (width - panel) / 2
  // The library owns all pointer input while it is open. Return to the
  // visitor's dragged position when it closes, without saving over it.
  return {
    w, h, y: height - h,
    x: panel > 0 ? (right ? Math.min(width - w, Math.max(x, width - room + 8)) : Math.max(0, Math.min(x, room - w - 8))) : x,
    origin: right ? 'right' : 'left',
    scale: 1, interactive: !panel,
  }
}
