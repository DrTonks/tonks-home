// Rig for the original right-facing 124 × 223 profile. Sample real costume
// pieces, keeping hard pixel edges and using the front pose for the trousers.
import { SIDE_SCALE, FRAME_H, FRAME_W, type Foot, type Pose } from './gait'

type Pen = CanvasRenderingContext2D
type Image = HTMLImageElement
function clipped(c: Pen, image: Image, path: Path2D) {
  c.save()
  c.clip(path)
  c.drawImage(image, 0, 0)
  c.restore()
}
// Peak angle in radians on either side of each arm's resting pose.
const ARM_SWING = 0.32
const sleeve = new Path2D('M59 118 L70 123 L70 134 L63 152 L58 162 L53 174 L38 172 L39 151 L49 142 L51 133 Z')
const coat = new Path2D('M54 144 L76 150 L76 180 L70 200 L60 202 L47 198 L33 191 L33 179 L39 178 L55 178 L60 159 Z')
const lining = new Path2D('M58 118 L72 119 L73 180 L36 183 L42 158 L47 146 Z')
const trunk = new Path2D('M53 108 L90 108 L96 151 L96 171 L94 177 L68 179 L62 151 Z')
const seam = new Path2D('M58 118 L47 146 L42 158 L36 183')
const head = new Path2D('M0 0 H124 V107 L96 108 L86 110 L72 108 L69 126 L58 121 L48 149 L0 151 Z')

function arm(c: Pen, side: Image, x: number, angle: number) {
  c.save()
  c.translate(x, 123)
  c.rotate(angle)
  c.translate(-64, -123)
  clipped(c, side, sleeve)
  c.restore()
}

function segment(c: Pen, front: Image, y: number, x1: number, y1: number, x2: number, y2: number) {
  c.save()
  c.translate(x1, y1)
  c.rotate(-Math.atan2(x2 - x1, y2 - y1))
  c.drawImage(front, 54, y, 18, 17, -9, -1, 18, Math.hypot(x2 - x1, y2 - y1) + 2)
  c.restore()
}

// Two-link leg. Keep each planted boot level, flex the knee on the swing
// and rotate the shoe around the ankle instead of rotating a straight leg.
function leg(c: Pen, front: Image, side: Image, foot: Foot, hip: number, y: number) {
  const ax = hip + foot.x
  const ay = 215 - foot.lift
  const len = Math.hypot(foot.x, ay - y)
  const bend = Math.sqrt(Math.max(0, 20 ** 2 - len ** 2 / 4)) * (.24 + foot.lift / 23)
  const kx = hip + foot.x / 2 + bend * (ay - y) / len
  const ky = (ay + y) / 2 - bend * foot.x / len
  c.beginPath()
  c.arc(kx, ky, 8.7, 0, 2 * Math.PI)
  c.fillStyle = '#2b202b'
  c.fill()
  segment(c, front, 178, hip, y, kx, ky)
  segment(c, front, 193, kx, ky, ax, ay)
  c.save()
  c.translate(ax, ay)
  c.rotate(foot.pitch)
  c.drawImage(side, 59, 207, 32, 16, -11, -8, 32, 16)
  c.restore()
}

export function drawProfile(c: Pen, front: Image, side: Image, pose: Pose) {
  c.clearRect(0, 0, FRAME_W, FRAME_H)
  c.save()
  // Match crown, eye line and sole to idle.png. The side profile includes
  // less hair behind the head, so the back needs a little extra width.
  c.translate(3, 2)
  c.scale(SIDE_SCALE, 1)
  c.imageSmoothingEnabled = true
  const { near, far, rise, sway } = pose
  const dy = 2 - rise
  const hip = 178 + dy
  c.save()
  c.translate(0, dy)
  arm(c, side, 81, -.36 - ARM_SWING * sway)
  c.restore()
  leg(c, front, side, far, 77, hip)
  leg(c, front, side, near, 71, hip)
  c.translate(0, dy)
  c.save()
  c.translate(66, 151)
  c.rotate(.03 * sway + .04 * (near.lift + far.lift) / 9)
  c.translate(-66, -151)
  // The hand is painted onto the coat in the source. Continue the adjacent
  // fabric behind the sleeve so that a swing reveals the pocket only.
  c.save()
  c.clip(lining)
  c.drawImage(side, 66, 137, 10, 22, 36, 117, 38, 69)
  c.drawImage(side, 54, 162, 20, 25, 48, 155, 25, 31)
  c.restore()
  c.strokeStyle = '#1d1820'
  c.lineWidth = 2
  c.stroke(seam)
  clipped(c, side, coat)
  c.restore()
  clipped(c, side, trunk)
  arm(c, side, 64, -.30 + ARM_SWING * sway)
  // The profile eye line sits higher than turnside.png. Keep the crown
  // above the collar without moving the shoulder, ankle or planted shoe.
  c.translate(2.5, 0)
  c.scale(1.05, 1.04)
  c.translate(67, 104)
  c.rotate(.011 * sway)
  c.translate(-67, -104)
  clipped(c, side, head)
  c.restore()
}
