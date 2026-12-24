import { onMounted, onScopeDispose } from 'vue'

// Drawing is local to each click. A burst shares one rAF, never a viewport canvas.
const interval = 90
const lifetime = 700
const size = 176
const tau = 2 * Math.PI
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const random = (min: number, range: number) => min + Math.random() * range

function burst(x: number, y: number, time: number, host: HTMLElement) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = canvas.height = size * scale
  canvas.setAttribute('aria-hidden', 'true')
  canvas.className = 'click-halo'
  canvas.style.cssText = `pointer-events:none;position:fixed;contain:strict;z-index:2147483646;width:${size}px;height:${size}px;left:${x - size / 2}px;top:${y - size / 2}px`
  // On this small transient surface prefer a software backing store. It
  // avoids an expensive first gradient/shader setup on some Chromium GPUs.
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) return
  c.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2)
  const night = document.documentElement.classList.contains('dark')
  const tint = night ? '255,195,91' : '133,210,255'
  const core = night ? '#fff1cc' : '#e8f8ff'
  // Cache the radial falloff in unit coordinates, then scale during playback.
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, 1.32)
  glow.addColorStop(0, `rgba(${tint},0)`)
  glow.addColorStop(.59, `rgba(${tint},.06)`)
  glow.addColorStop(.75, `rgba(${tint},.86)`)
  glow.addColorStop(.79, `rgba(${tint},.44)`)
  glow.addColorStop(1, `rgba(${tint},0)`)
  const flash = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  flash.addColorStop(0, 'white')
  flash.addColorStop(.2, core)
  flash.addColorStop(.54, `rgba(${tint},.5)`)
  flash.addColorStop(1, `rgba(${tint},0)`)
  const bands = Array.from({ length: 2 }, () => ({
    radius: random(42, 7), angle: Math.random() * tau, speed: random(4.6, 2),
  }))
  const shards = Array.from({ length: 4 }, () => ({
    angle: Math.random() * tau, distance: random(35, 6), speed: random(24, 9),
    life: random(600, 100), radius: random(5, 5), sign: Math.random() < .5 ? -1 : 1,
  }))
  host.append(canvas)

  function draw(now: number) {
    if (!c) return
    const age = Math.max(0, now - time)
    c.clearRect(-size / 2, -size / 2, size, size)
    if (age < 200) {
      const r = 6 + 43 * (1 - (1 - age / 200) ** 3)
      c.save()
      c.scale(r, r)
      c.fillStyle = flash
      c.globalAlpha = clamp((200 - age) / 178)
      c.fillRect(-1, -1, 2, 2)
      c.restore()
    }
    if (age < 600) {
      const t = age / 600
      const extent = .14 + .86 * (1 - (1 - t) ** 3.7)
      const alpha = (.3 + .7 * smooth(t / .16)) * (1 - smooth((t - .17) / .83))
      for (const band of bands) {
        const r = extent * band.radius
        c.save()
        c.rotate(band.angle - band.speed * t * (1 - .36 * t))
        c.scale(r, r)
        c.fillStyle = glow
        c.globalAlpha = alpha * .83
        c.fillRect(-1.32, -1.32, 2.64, 2.64)
        const edge = c.createLinearGradient(-1, -.6, 1, .6)
        edge.addColorStop(0, 'white')
        edge.addColorStop(.39, core)
        edge.addColorStop(1, `rgb(${tint})`)
        c.strokeStyle = c.fillStyle = edge
        c.globalAlpha = alpha
        c.lineWidth = .022
        for (let i = 0; i < 3; i++) {
          c.rotate(tau / 3)
          const end = 1.95 * alpha
          c.beginPath()
          c.arc(0, 0, 1, 0, end)
          c.arc(0, 0, .91, end, 0, true)
          c.fill()
          c.beginPath()
          c.arc(0, 0, 1.075, .15, .15 + end * .7)
          c.stroke()
          c.beginPath()
          c.moveTo(.99, -.01)
          c.lineTo(.83, -.01)
          c.lineTo(.93, -.13)
          c.fill()
        }
        c.restore()
      }
    }
    for (const shard of shards) {
      const t = age / shard.life
      if (t >= 1) continue
      const r = shard.distance + age * shard.speed / 1000
      const k = shard.radius * smooth(t / .15) * (1 - smooth((t - .15) / .85))
      c.save()
      c.translate(Math.cos(shard.angle) * r, Math.sin(shard.angle) * r)
      c.globalAlpha = t < .28 ? 1 : Math.cos((t - .28) * 17) ** 2
      c.fillStyle = t < .2 ? core : `rgb(${tint})`
      c.beginPath()
      c.moveTo(0, -k * shard.sign)
      c.lineTo(k * .87, k * .5 * shard.sign)
      c.lineTo(-k * .87, k * .5 * shard.sign)
      c.fill()
      c.restore()
    }
  }
  return { time, canvas, draw }
}

export function useClickHalo() {
  const enabled = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)')
  const active: NonNullable<ReturnType<typeof burst>>[] = []
  let frame = 0
  let last = -Infinity
  function clear() {
    cancelAnimationFrame(frame)
    frame = 0
    last = -Infinity
    for (const item of active.splice(0)) item.canvas.remove()
  }
  function render(time: number) {
    while (active.length && time - active[0].time >= lifetime) active.shift()?.canvas.remove()
    for (const item of active) item.draw(time)
    frame = active.length ? requestAnimationFrame(render) : 0
  }
  function showHalo(x: number, y: number, host: HTMLElement = document.body) {
    if (!enabled.matches || document.hidden) return
    const time = performance.now()
    if (time - last < interval) return
    const item = burst(x, y, time, host)
    if (!item) return
    last = time
    if (active.length >= 4) active.shift()?.canvas.remove()
    active.push(item)
    if (!frame) frame = requestAnimationFrame(render)
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', clear)
    enabled.addEventListener('change', clear)
  })
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', clear)
    enabled.removeEventListener('change', clear)
    clear()
  })
  return showHalo
}
