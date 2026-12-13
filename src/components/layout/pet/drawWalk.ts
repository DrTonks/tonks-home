// Keep the three-quarter view of turnside.png, including both eyes.
// All paths are in its original 150 × 228 space, with the sole near y=224.
import { bootPlacement, TURN_FIT_X, TURN_FIT_Y, FRAME_H, FRAME_W, type Foot, type Pose } from './gait'
import { turnHairPath } from './petHair'

const hairMask = new Path2D(turnHairPath())

type Pen = CanvasRenderingContext2D
type Image = HTMLImageElement | HTMLCanvasElement
const shadow = new WeakMap<Image, HTMLCanvasElement>()
function shaded(img: Image) {
  const cached = shadow.get(img)
  if (cached) return cached
  const temp = document.createElement('canvas')
  temp.width = img.width
  temp.height = img.height
  const pen = temp.getContext('2d')!
  pen.drawImage(img, 0, 0)
  pen.globalCompositeOperation = 'source-atop'
  pen.fillStyle = 'rgba(14, 9, 29, .36)'
  pen.fillRect(0, 0, temp.width, temp.height)
  shadow.set(img, temp)
  return temp
}

const ARM_SWING = .10
const sleeve = new Path2D('M51 129 L60 132 L60 141 L54 157 L49 164 L47 177 L39 178 L32 171 L32 160 L43 148 Z')
const cuff = new Path2D('M105 129 L113 129 L119 151 L133 157 L132 178 L119 179 L111 157 Z')
// The collar, bow and lapels belong to the torso, including during the
// half-turn when the head and body come from different source images.
// Keep the hem seam below the bow, inside the dark waistband.
const coat = new Path2D('M53 143 H111 L113 162 L117 167 L117 198 L109 207 H105 L105 181 H69 L69 211 L42 195 L43 181 L51 173 Z')
const shirt = new Path2D('M51 134 L58 116 L68 106 H104 L113 122 L116 144 L111 148 H52 Z')
const head = new Path2D('M0 0 H150 V152 L122 153 L114 134 L108 117 L101 110 L94 107 H66 L60 112 L60 136 L50 133 L39 155 L33 155 L35 91 L35 67 H0 Z')
// Rear lock overlaps the solid hair above the ear. The face stays level.
const lock = new Path2D('M0 66 H36 L35 120 L49 131 L39 155 H0 Z')
// The hair and the rotating shoulders separate by a few pixels during
// a pivot. Keep a continuous inner layer behind the neckline.
const lining = new Path2D('M42 101 H116 L120 141 L93 134 H53 L39 154 Z')
const frontBody = new Path2D('M26 155 L39 130 L46 118 L55 106 H98 L108 119 L116 133 L120 148 L128 153 L134 163 V226 H18 V163 Z')

// The chin used to be the bottom of a translated face cutout. That cut
// both side locks in two. Keep the face rigid between the temples and
// carry its motion down each lock, fading it out before the shoulders.
const turns = new WeakMap<Image, Map<number, HTMLCanvasElement>>()
function turnHead(image: Image, dx: number, profile: boolean): Image {
  if (!dx) return image
  let poses = turns.get(image)
  if (!poses) {
    poses = new Map()
    turns.set(image, poses)
  }
  const cached = poses.get(dx)
  if (cached) return cached

  // Compose at native resolution before the walk rig mirrors or translates
  // by fractional pixels. Only the seven intermediate poses need a canvas.
  const frame = document.createElement('canvas')
  frame.width = FRAME_W
  frame.height = FRAME_H
  const pen = frame.getContext('2d')!
  const [start, left, neckL, neckR, right, end] = profile
    ? [36, 57, 67, 106, 123, 137]
    : [14, 40, 56, 96, 109, 135]
  const chin = 107
  const shoulder = 127
  function band(x: number, to: number, y: number, height: number, a: number, b: number) {
    pen.drawImage(image, x, y, to - x, height, x + a, y, to - x + b - a, height)
  }
  band(0, start, 0, shoulder, 0, 0)
  band(start, left, 0, chin, 0, dx)
  band(left, right, 0, chin, dx, dx)
  band(right, end, 0, chin, dx, 0)
  band(end, FRAME_W, 0, shoulder, 0, 0)
  band(neckL, neckR, chin, shoulder - chin, 0, 0)
  for (let y = chin; y < shoulder; y += 2) {
    const d = Math.round(dx * (shoulder - y) / (shoulder - chin))
    band(start, left, y, 2, 0, d)
    band(left, neckL, y, 2, d, 0)
    band(neckR, right, y, 2, 0, d)
    band(right, end, y, 2, d, 0)
  }
  band(0, FRAME_W, shoulder, FRAME_H - shoulder, 0, 0)
  poses.set(dx, frame)
  return frame
}

function layer(c: Pen, image: Image, path: Path2D, x: number, y: number, angle: number) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.translate(-x, -y)
  c.clip(path)
  if (path === lock || path === head) c.clip(hairMask, 'evenodd')
  c.drawImage(image, 0, 0)
  c.restore()
}

function segment(c: Pen, turn: Image, near: boolean, thigh: boolean, x1: number, y1: number, x2: number, y2: number) {
  c.save()
  c.translate(x1, y1)
  c.rotate(-Math.atan2(x2 - x1, y2 - y1))
  // Avoid the coat edges and keep each strip aligned with its own boot centre.
  c.drawImage(turn, near ? 68 : 88, thigh ? 178 : 195, 17, thigh ? 18 : 14,
    near ? -6 : -10, -1, 17, Math.hypot(x2 - x1, y2 - y1) + 2)
  c.restore()
}

// Bend the supporting knee after contact and lead the swinging leg with its knee.
function leg(c: Pen, turn: Image, side: Image, foot: Foot, near: boolean, y: number, shift: number, load: number, pivotStep: number) {
  const hip = (near ? 74 + 7 * foot.travel : 98 - 9 * foot.travel) + shift
  const { x: ax, y: ay } = bootPlacement(foot, near, pivotStep)
  const len = Math.hypot(ax - hip, ay - y)
  const bend = .6 * foot.travel + .98 * foot.lift + 3.4 * load + 7 * Math.max(0, foot.pitch)
  const kx = (hip + ax) / 2 + bend * (ay - y) / len
  const ky = (ay + y) / 2 - bend * (ax - hip) / len
  c.beginPath()
  c.arc(kx, ky, 8.7, 0, 2 * Math.PI)
  c.fillStyle = '#2b202b'
  c.fill()
  segment(c, turn, near, true, hip, y, kx, ky)
  segment(c, turn, near, false, kx, ky, ax, ay)
  c.save()
  c.translate(ax, ay)
  c.rotate(foot.pitch)
  // Use the matching toe from the standing sprite as the foot plants.
  // The profile toe only comes forward during the swing.
  if (foot.travel < 1) {
    // Fade the exposed edge below the profile sole before it leaves the frame.
    c.globalAlpha = Math.min(1, (1 - foot.travel) * 4)
    c.drawImage(turn, near ? 64 : 88, 209, 20, 17, -10, -8, 20, 17)
  }
  if (foot.travel > 0) {
    c.globalAlpha = foot.travel
    c.drawImage(side, 59, 207, 32, 16, -10, -8, 20 + 8 * foot.travel, 16)
  }
  c.restore()
}

export function drawProfile(c: Pen, front: Image, side: Image, pose: Pose, turn: Image, yaw = 1) {
  c.clearRect(0, 0, FRAME_W, FRAME_H)
  c.save()
  c.imageSmoothingEnabled = true
  // Head leads, then the shoulders rotate and the near boot takes a
  // small pivot step. Never alpha-blend two sets of eyes.
  if (Math.abs(yaw) < .5) {
    c.drawImage(turnHead(front, Math.round(17 * yaw), false), 0, 0)
    c.restore()
    return
  }
  if (Math.abs(yaw) === .5) {
    // Transfer weight about the ankles; the front shirt moves as one piece.
    c.fillStyle = '#25212d'
    c.fill(lining)
    c.save()
    c.translate(75, 220)
    c.rotate(Math.sign(yaw) * .045)
    c.translate(-75, -220)
    c.clip(frontBody)
    c.drawImage(front, 0, 0)
    c.restore()
    if (yaw < 0) { c.translate(FRAME_W, 0); c.scale(-1, 1) }
    // Leave one pixel at the outer edge of the rear lock during the pivot.
    layer(c, turn, lock, 32, 68, .014)
    layer(c, turnHead(turn, -7, true), head, 83, 110, 0)
    c.restore()
    return
  }
  c.translate(FRAME_W / 2 * (1 - TURN_FIT_X), 0)
  c.scale(TURN_FIT_X, TURN_FIT_Y)
  const pivotStep = (1 - Math.abs(yaw)) * 2
  const { near, far, rise, sway, load, lean, hair, hem } = pose
  // At rest use the very same frame as cursor tracking, including its hair mask.
  if (!pivotStep && !lean && !near.x && !far.x && !sway && !load) {
    c.clip(hairMask, 'evenodd')
    c.drawImage(turn, 0, 0)
    c.restore()
    return
  }
  const stride = Math.max(near.travel, far.travel)
  const shoulderLead = 11 * pivotStep
  const shift = pose.shift - shoulderLead
  const dy = 2 - rise
  // Inner lining stays behind both legs as the hem swings open.
  c.fillStyle = '#27222d'
  c.beginPath()
  c.ellipse(84 + shift, 181 + dy, 33, 30 - 6 * stride, 0, 0, Math.PI * 2)
  c.fill()
  // Keep the lining and the tails of the coat behind both ankles.
  c.fillStyle = '#100e17'
  c.fillRect(81 + shift, 181 + dy, 10, 29 - 6 * stride)
  c.drawImage(turn, 53, 196, 15, 16, 53 + shift, 196 + dy, 15, 16)
  c.drawImage(turn, 106, 196, 12, 16, 106 + shift, 196 + dy, 12, 16)
  // Mirror the whole rig in the caller. Legs and elbows swing in opposition.
  leg(c, turn, shaded(side), far, false, 175 + dy, shift, load, pivotStep)
  leg(c, turn, side, near, true, 175 + dy, shift, load, pivotStep)
  // Once both ankles are within two pixels of home, ease the inner seams
  // back to the unbent fabric. Keep the silhouette and toes on the rig.
  if (!pivotStep) {
    const gap = Math.max(Math.abs(near.x), Math.abs(far.x), near.lift, far.lift,
      Math.abs(near.pitch) * 10, Math.abs(far.pitch) * 10, 50 * Math.abs(lean))
    if (gap < 2) {
      c.globalAlpha = 1 - gap / 2
      c.drawImage(turn, 68, 177, 38, 33, 68, 177, 38, 33)
      c.globalAlpha = 1
    }
  }
  c.translate(83 + shift, 175 + dy)
  c.rotate(lean)
  c.translate(-83, -175)
  c.fillStyle = '#25212d'
  c.fill(lining)
  c.fillStyle = '#9a989b'
  c.fillRect(52, 129, 12, 27)
  c.fillRect(104, 128, 10, 23)
  // Keep the far shoulder connected underneath the hair on a backswing.
  c.fillStyle = '#25212d'
  c.beginPath()
  c.moveTo(108, 132)
  c.lineTo(119 + shoulderLead, 126)
  c.lineTo(125 + shoulderLead, 149)
  c.lineTo(120, 151)
  c.lineTo(116, 157)
  c.lineTo(107, 141)
  c.fill()
  c.fillStyle = '#2b2630'
  c.fillRect(106, 154, 7, 33)
  layer(c, turn, cuff, 111, 137, -.72 * ARM_SWING * sway)
  layer(c, turn, coat, 83, 143, hem - .25 * lean)
  layer(c, turn, sleeve, 55, 137, -.055 * stride + ARM_SWING * sway)
  layer(c, turn, shirt, 83, 125, 0)
  // Turn the neck back by the torso angle so the eyes remain level.
  c.translate(83, 110)
  c.rotate(-lean)
  c.translate(-83 + shoulderLead, -110)
  layer(c, turn, lock, 32, 68, hair + .025 * pivotStep)
  layer(c, turnHead(turn, -Math.round(7 * pivotStep), true), head, 83, 110, 0)
  c.restore()
}
