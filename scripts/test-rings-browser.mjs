// Run against one local build or compare two: node scripts/test-rings-browser.mjs old-dist dist
// Each frame uses the same shader clock and pointer so asynchronous GPU timing
// cannot masquerade as an artwork change. No screenshot files are written.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { preview } from 'vite'

const runtime = process.env.PLAYWRIGHT_MODULE_PATH
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright')
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--mute-audio', '--enable-unsafe-swiftshader'],
})

async function render(dir, checkFallback = true) {
  const server = await preview({
    configFile: false, logLevel: 'error', build: { outDir: resolve(dir) },
    preview: { host: '127.0.0.1', port: 0 },
  })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, colorScheme: 'light' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', message => {
    if (message.type() === 'error' && /unable to create webgl context|Cannot set properties of null.*renderer/i.test(message.text())) {
      errors.push(message.text())
    }
  })
  try {
    await page.route('**/*', r => {
      const u = new URL(r.request().url())
      if (u.origin !== origin) return r.abort()
      if (u.pathname.startsWith('/api/')) return r.fulfill({ json: { success: false, data: [], music: [], posts: [] } })
      return r.continue()
    })
    await page.addInitScript(() => {
      Object.assign(localStorage, { theme: sessionStorage.noWebGL ? 'dark' : 'light', welcome_shown_version: '1.5', home_expanded: '0' })
      const state = window.ringTest = { frames: [], lit: [], draws: 0 }
      for (const method of ['drawArrays', 'drawElements']) {
        const proto = WebGL2RenderingContext.prototype
        const draw = proto[method]
        proto[method] = function (...args) {
          if (!this.canvas.closest?.('.rings-layer')) return draw.apply(this, args)
          state.draws++
          const i = state.frames.length
          if (i >= 60) return draw.apply(this, args)
          const program = this.getParameter(this.CURRENT_PROGRAM)
          const loc = name => this.getUniformLocation(program, name)
          this.uniform1f(loc('uTime'), i * 3.45 / 60)
          this.uniform1f(loc('uOpacity'), 0.7 * (1 - 0.95 ** (i + 1)))
          this.uniform2f(loc('uMouse'), Math.sin(i * 0.1) * 0.3, Math.cos(i * 0.13) * 0.3)
          draw.apply(this, args)
          const w = this.drawingBufferWidth, h = this.drawingBufferHeight
          const pixels = new Uint8Array(w * h * 4)
          this.readPixels(0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, pixels)
          let litPixels = 0
          for (let j = 3; j < pixels.length; j += 4) if (pixels[j] > 20) litPixels++
          state.lit.push(litPixels)
          state.frames.push(crypto.subtle.digest('SHA-256', pixels).then(buffer => [...new Uint8Array(buffer)].join('.')))
        }
      }
    })
    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    await page.locator('.avatar-spin-layer button').click({ timeout: 20000 })
    await page.waitForFunction(() => window.ringTest.frames.length === 60, null, { timeout: 45000 })
    const result = await page.evaluate(async () => ({
      hashes: await Promise.all(window.ringTest.frames),
      maxLit: Math.max(...window.ringTest.lit),
    }))
    assert.ok(result.maxLit > 1000)
    await page.setViewportSize({ width: 1230, height: 780 })
    await page.waitForFunction(() => document.querySelector('.rings-layer canvas')?.width === 1230)
    const recovery = await page.evaluate(async () => {
      const canvas = document.querySelector('.rings-layer canvas')
      const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
      if (!ext) return false
      const lost = new Promise(r => canvas.addEventListener('webglcontextlost', r, { once: true }))
      ext.loseContext()
      await lost
      const restored = new Promise(r => canvas.addEventListener('webglcontextrestored', r, { once: true }))
      // Dispatch loss completely before the driver accepts a restore request.
      setTimeout(() => ext.restoreContext(), 160)
      await Promise.race([restored, new Promise((_, reject) => setTimeout(() => reject(Error('context timeout')), 5000))])
      window.ringTest.draws = 0
      return true
    })
    if (recovery) await page.waitForFunction(() => window.ringTest.draws >= 3)
    await page.locator('.theme-toggle').click()
    await page.waitForSelector('.rings-layer canvas', { state: 'detached' })
    await page.waitForSelector('.galaxy-canvas canvas')
    if (checkFallback) {
      assert.equal(await page.locator('.galaxy-canvas canvas').evaluate(canvas =>
        (canvas.getContext('webgl2') || canvas.getContext('webgl')).getContextAttributes().antialias), false)
      await page.evaluate(() => { sessionStorage.noWebGL = '1' })
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.startsWith('webgl') ? null : getContext.call(this, type, ...args)
        }
      })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForSelector('.galaxy-gradient')
      await page.waitForSelector('.galaxy-canvas')
      assert.equal(await page.locator('.galaxy-canvas canvas').count(), 0)
      await page.locator('.theme-toggle').click()
      await page.waitForSelector('.bg-base')
    }
    assert.deepEqual(errors, [])
    console.log(dir, result.hashes.length, 'frames; max lit', result.maxLit, 'resize OK, recovery', recovery)
    return result.hashes
  } finally {
    await page.close()
    await new Promise(r => server.httpServer.close(r))
  }
}
try {
  const [base = 'dist', next] = process.argv.slice(2)
  const a = await render(base, !next)
  if (next) {
    const b = await render(next)
    const equal = a.filter((frame, i) => frame === b[i]).length
    console.log('Identical RGBA frames:', equal, '/', a.length)
    assert.equal(equal, a.length)
  }
} finally {
  await browser.close()
}
