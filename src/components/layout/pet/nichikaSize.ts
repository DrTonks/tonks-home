import { fitCanvas } from './usePetPlacement'

// The hit area excludes the transparent canvas margins. Screen coordinates
// always refer to the bottom edge, even while the panel is animating.
function residentHeight(width: number, height: number) {
  // The status card ends at 42/45vh. In tall narrow windows, leave its
  // refresh control clear by fitting the head either beside or below it.
  const compact = width <= 1200
  const cardWidth = compact ? 207 : Math.min(280, Math.max(220, width * .18))
  const gap = width * (compact ? .44 : .4) - cardWidth
  const beside = (gap + 12) / .33
  const below = compact ? height * .58 + 82 : height * .55 + 100
  // Keep the hit area anchored to the viewport. The last 4% of the standing
  // portrait extends below the screen so the cropped legs end cleanly.
  return Math.round(Math.min(height * .87, width * .95, 960, Math.max(beside, below)) * .885)
}

// Use the resident's scale. Reserve space for a bilingual lyric (up to
// three lines per language) so changing lines never resizes the canvas.
export function guestHeight(width: number, height: number, panel: number) {
  const room = (width - panel) / 2
  const besidePanel = Math.max(235, (room - 10) * 2.45)
  const belowLyrics = Math.max(height * .56, height - 160)
  return Math.min(residentHeight(width, height), belowLyrics, besidePanel)
}

// Use the same side gutters for every home dialog. Keep the projected size
// fixed through a drag and apply the parking constraint only on release.
export function nichikaLayout(width: number, height: number, at: number, panel: number,
  guest = false, dragging = false) {
  const baseHeight = guest ? guestHeight(width, height, panel) : residentHeight(width, height)
  const baseWidth = Math.round(baseHeight * 1.04 * .37)
  const scale = panel && !guest ? fitCanvas(width, panel, baseWidth + 12).scale : 1
  const w = Math.round(baseWidth * scale)
  const h = Math.round(baseHeight * scale)
  const travel = width - w
  const limit = Math.max(0, (width - panel) / 2 - w - (guest ? 8 : 16))
  const x = at * travel
  const parked = at < .5 ? Math.min(x, limit) : Math.max(x, travel - limit)
  return { w, h, y: height - h, x: !panel || dragging ? x : parked }
}
