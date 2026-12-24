import lines from '@/data/nichika-lines.json'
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

// Keep history in memory only. Don't repeat an idle line during this visit.
export function createRepertoire() {
  const used = new Set<string>()
  let last = ''
  let count = 0
  let previous = -Infinity
  function draw(scenes: Scene[], repeat = false) {
    const pool = scenes.flatMap(scene => lines[scene])
    const unused = pool.filter(text => !used.has(text))
    if (!unused.length && !repeat) return
    if (!unused.length) pool.forEach(text => used.delete(text))
    last = pick(unused.length ? unused : pool.filter(text => text !== last))
    used.add(last)
    return last
  }
  function poke(now: number) {
    if (now - previous < 650) return
    count = now - previous < 5200 ? count + 1 : 1
    previous = now
    const scene = count >= 4 ? 'annoyed' : count > 1 ? 'again' : 'poke'
    if (count >= 4) previous += 3500
    return { scene, text: draw([scene], true)! }
  }
  return { draw, poke }
}
