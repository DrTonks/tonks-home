// Run against pnpm dev. Only the carousel's idle delay is skipped.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'

const runtime = process.env.PLAYWRIGHT_MODULE_PATH
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright')
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5173').origin
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
const policy = await readFile(new URL('../src/lib/welcomePolicy.ts', import.meta.url), 'utf8')
const version = policy.match(/WELCOME_VERSION\s*=\s*['"]([^'"]+)/)?.[1]
assert.ok(version)
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, colorScheme: 'light' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (/^\/(api|music|community)\//.test(url.pathname)) {
      return route.fulfill({ json: { items: [], music: [], data: [], code: 0 } })
    }
    return route.continue()
  })
  await page.addInitScript(version => {
    Object.assign(localStorage, { theme: 'light', welcome_shown_version: version, home_expanded: '0' })
    const timeout = window.setTimeout
    window.setTimeout = (fn, ms, ...args) => {
      if (ms === 12000 && fn.name === 'advanceBackground') {
        window.nextFade = () => {
          window.nextFade = null
          fn()
        }
        return timeout(() => {}, ms)
      }
      return timeout(fn, ms, ...args)
    }
    const decode = HTMLImageElement.prototype.decode
    window.decoded = []
    HTMLImageElement.prototype.decode = async function () {
      await decode.call(this)
      if (this.src.endsWith('/darkbg/d3.png')) await new Promise(resolve => { window.releaseThird = resolve })
      if (/\/(light|dark)bg\//.test(this.src)) window.decoded.push(this.src)
    }
  }, version)
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.nextFade && window.releaseThird && window.decoded.length >= 7)
  await page.evaluate(() => window.nextFade())
  await page.waitForFunction(() => document.querySelector('.theme-carousel-art-stage .is-entering'))
  // Freeze the real CSS animations at their midpoint. Both themes must retain
  // their own base opacity and both animation objects during rapid switches.
  await page.evaluate(() => {
    const stage = document.querySelector('.theme-carousel-art-stage')
    window.fades = stage.getAnimations({ subtree: true })
    for (const animation of window.fades) {
      animation.pause()
      animation.currentTime = 900
    }
  })
  for (const dark of [false, true, false]) {
    if (dark !== await page.evaluate(() => document.documentElement.classList.contains('dark'))) {
      await page.evaluate(() => document.querySelector('.theme-toggle').click())
      await page.waitForFunction(dark => document.documentElement.classList.contains('dark') === dark, dark)
    }
    const state = await page.evaluate(() => {
      const stage = document.querySelector('.theme-carousel-art-stage')
      return [...stage.children].map(el => [
        window.fades.includes(el.getAnimations()[0]),
        el.firstElementChild?.src.split('/').pop(),
        Number(getComputedStyle(el).opacity).toFixed(3),
      ])
    })
    assert.deepEqual(state, [1, 2].map(i => [true, (dark ? 'd' : 'l') + i + '.png', dark ? '0.060' : '0.100']))
  }
  await page.evaluate(() => window.fades.forEach(animation => animation.play()))
  await page.waitForFunction(() => window.nextFade && document.querySelectorAll('.theme-carousel-art-stage img').length === 1)
  assert.equal(await page.locator('.theme-carousel-art-stage img').evaluate(img => img.src.endsWith('/l2.png')), true)

  // A reduced-motion fade should settle promptly and skip the undecoded third pair.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(() => window.nextFade())
  await page.waitForFunction(() => window.nextFade, null, { timeout: 1200 })
  assert.equal(await page.locator('.theme-carousel-art-stage img').evaluate(img => img.src.endsWith('/l4.png')), true)
  await page.evaluate(() => window.releaseThird())
  // Collapsing into the mobile layout removes the desktop stage mid-fade.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => window.nextFade())
  await page.waitForFunction(() => document.querySelector('.theme-carousel-art-stage .is-entering'))
  await page.setViewportSize({ width: 600, height: 760 })
  await page.waitForFunction(() => !document.querySelector('.theme-carousel-art-stage'))
  await page.setViewportSize({ width: 1280, height: 760 })
  await page.waitForFunction(() => document.querySelector('.theme-carousel-art-stage img'))
  assert.equal(await page.locator('.theme-carousel-art-stage img').count(), 1)
  assert.deepEqual(errors, [])
  console.log('Wallpaper crossfade, rapid theme changes, decode gating and reduced motion passed.')
} finally {
  await browser.close()
}
