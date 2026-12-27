import lines from '@/data/nichika-lines.json'
import type { FaceChange, Performance } from './nichikaExpression'
import { clauseEnd } from './useSpeechBubble'
import type { WelcomeActor } from '../welcome/actor'

const urls = import.meta.glob<string>('/src/assets/nichika-motions/*.bin', { query: '?url', import: 'default' })
export async function extraMotions(hash: string, signal: AbortSignal) {
  const key = hash.replace(/[^a-zA-Z0-9]/g, '_')
  const load = urls['/src/assets/nichika-motions/' + key + '.bin']
  if (!load || !window.DecompressionStream) return
  const response = await fetch(await load(), { signal, credentials: 'omit' })
  if (!response.ok || !response.body) return
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
}

export type Pose = Parameters<WelcomeActor['pose']>[0]
type Scene = keyof typeof lines
export function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!
}

export function dailyScenes(now: Date): Scene[] {
  const h = now.getHours()
  const time = h < 6 || h >= 23 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
  const scenes: Scene[] = [time, 'practice', 'shop', 'quiet']
  if (now.getDay() % 6 === 0) scenes.push('weekend')
  return scenes
}

// Choose the line, expression and optional sticker as one reply. A pose name
// describes the body only: anger1 is the hands-on-hips stance, even for a smile.
type Tap = {
  scene: Scene
  sticker: string
  weight: [number, number, number] // first, repeated, fourth
  looks: [Performance, ...Performance[]]
}
const taps: Tap[] = [
  { scene: 'poke', sticker: 'n_wave', weight: [5, 0, 0],
    looks: [['touch', 'smile', 'wait'], ['smile2', 'smile', 'excite']] },
  { scene: 'startled', sticker: 'n_startle', weight: [3, 1, 0],
    looks: [['surp2', 'surp', 'surp'], ['touch', 'surp', 'surp']] },
  { scene: 'flustered', sticker: 'n_sweat', weight: [2, 2, 1],
    looks: [['shy1', 'shy', 'shy'], ['think2', 'shy', 'shy']] },
  { scene: 'greet', sticker: 'n_ok', weight: [2, 0, 0],
    looks: [['wait1', 'smile', 'smile1'], ['smile1', 'smile', 'excite']] },
  { scene: 'again', sticker: 'n_curious', weight: [0, 3, 1],
    looks: [['think1', 'wait', 'serious'], ['think2', 'wait', 'surp']] },
  { scene: 'indulgent', sticker: 'n_cheer', weight: [0, 4, 4],
    looks: [['anger1', 'smile', 'smile2'], ['smile2', 'smile', 'smile1']] },
  { scene: 'tease', sticker: 'n_star', weight: [0, 4, 3],
    looks: [['anger1', 'smile', 'excite'], ['anger1', 'smile', 'wait']] },
  { scene: 'wry', sticker: 'n_flat', weight: [0, 2, 3],
    looks: [['wait2', 'rebellion', 'rebellion1'], ['think2', 'rebellion', 'rebellion2']] },
  { scene: 'annoyed', sticker: 'n_angry', weight: [0, 1, 4],
    looks: [['anger1', 'anger', 'close3'], ['anger1', 'anger', 'anger2'],
      ['think2', 'anger', 'rebellion1'], ['wait3', 'anger', 'close2']] },
]

// Give the line a turn only where the words support one. A pout that
// softens into a grin can keep the same pose and end on a friendly sticker.
export function stageTap(scene: Scene, text: string, sticker: string, expression: Performance) {
  const turns: FaceChange[] = []
  const chars = Array.from(text)
  const split = chars.findIndex((c, i) => i >= 3 && i < chars.length - 4 &&
    clauseEnd.test(c) && !clauseEnd.test(chars[i + 1]!))
  if (split >= 0) {
    const at = chars.slice(0, split + 1).join('').length
    if (scene === 'indulgent' && expression[0] === 'anger1') {
      turns.push({ at, lip: expression[1], face: expression[2] })
      expression = [expression[0], 'anger', 'anger2']
    } else if (scene === 'annoyed' && text.endsWith('？')) {
      turns.push({ at, lip: 'smile', face: expression[2] === 'close3' ? 'excite' : 'smile2' })
      sticker = 'n_cheer'
    } else if (scene === 'flustered' && text.endsWith('。')) {
      turns.push({ at, lip: 'smile', face: 'smile1' })
    } else if (scene === 'startled') {
      turns.push({ at, lip: 'shy', face: 'shy' })
    } else if (scene === 'again') {
      turns.push({ at, lip: 'smile', face: 'excite' })
    }
  }
  return { scene, text, sticker, expression, turns }
}

// Keep history in memory only. Don't repeat an idle line during this visit.
export function createRepertoire(random = Math.random) {
  const recent: Scene[] = []
  const lastLook = new Map<Scene, Performance>()
  let nextTap = -Infinity
  const used = new Set<string>()
  const lastLine = new Map<Scene, string>()
  let count = 0
  let previous = -Infinity
  function draw(scenes: Scene[], repeat = false) {
    const pool = scenes.flatMap(scene => lines[scene])
    const unused = pool.filter(text => !used.has(text))
    if (!unused.length && !repeat) return
    if (!unused.length) pool.forEach(text => used.delete(text))
    // Other reactions may have intervened since the end of this scene's deck.
    const fresh = unused.length ? unused : pool.filter(text => !scenes.some(scene => lastLine.get(scene) === text))
    const line = pick(fresh.length ? fresh : pool)
    used.add(line)
    for (const scene of scenes) if (lines[scene].includes(line)) lastLine.set(scene, line)
    return line
  }
  function poke(now: number) {
    if (now < nextTap) return
    count = now - previous < 5200 ? count + 1 : 1
    previous = now
    const tier = count === 1 ? 0 : count < 4 ? 1 : 2
    nextTap = now + 650
    if (count === 4) {
      nextTap += 3500
      count = 0
    }
    const pool = taps.filter(tap => tap.weight[tier] > 0)
    const fresh = pool.filter(tap => !recent.includes(tap.scene))
    const available = fresh.length ? fresh : pool
    let roll = random() * available.reduce((sum, tap) => sum + tap.weight[tier], 0)
    const tap = available.find(item => {
      roll -= item.weight[tier]
      return roll < 0
    }) ?? available.at(-1)!
    recent.push(tap.scene)
    if (recent.length > 2) recent.shift()

    const options = tap.looks.filter(look => look !== lastLook.get(tap.scene))
    const expression = options[Math.floor(random() * options.length)] ?? tap.looks[0]
    lastLook.set(tap.scene, expression)
    return stageTap(tap.scene, draw([tap.scene], true)!, tap.sticker, expression)
  }
  return { draw, poke }
}
