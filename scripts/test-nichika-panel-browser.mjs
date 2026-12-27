// Run against a local pnpm dev server. The throwaway context only uses local assets.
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
const browser = await chromium.launch({
  channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader', '--mute-audio'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(12000)
  page.setDefaultNavigationTimeout(45000)
  const errors = []
  page.on('pageerror', e => { console.error(e.message); errors.push(e.message) })
  const song = { filename: 'original.mp3', title: 'Eclipse', artist: 'Aimer', hasLyrics: true }
  const cover = {
    ...song, filename: 'alternate.mp3', artist: '七草日花', versionOf: song.filename, isAiCover: true,
  }
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/diary') {
      return route.fulfill({ json: { dates: [], entry: null, today: '2026-12-24' } })
    }
    if (url.pathname === '/api/weather') return route.fulfill({ json: {
      success: true, location: { city: '成都' }, now: { text: '晴', code: 0, temperature: 16 },
      tomorrow: { date: '2026-12-25', text: '晴', code: 0, low: 8, high: 20 },
      cached_at: new Date().toISOString(),
    } })
    if (url.pathname.endsWith('/music/list')) return route.fulfill({ json: { success: true, music: [song, cover] } })
    if (url.pathname.includes('/music/lyrics/')) {
      return route.fulfill({ body: '[00:00.00]测试歌词\n[03:54.00]尾声', contentType: 'text/plain' })
    }
    if (/^\/(api|community|music|images)\//.test(url.pathname) || route.request().method() !== 'GET') {
      return route.fulfill({ json: { data: [], items: [], code: 0, music: [] } })
    }
    return route.continue()
  })
  await page.addInitScript(version => {
    localStorage.setItem('pet_active_type', 'nichika')
    localStorage.setItem('welcome_shown_version', version)
    localStorage.setItem('home_expanded', '1')
  }, version)
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const pet = page.locator('.nichika-pet .figure')
  await pet.locator('canvas.drawn').waitFor()
  await page.waitForTimeout(1100)
  for (const [name, opener] of [
    ['diary', '[aria-label="打开日记"]'],
    ['help', '.status-card-trigger'],
    ['records', '[aria-label="打开曲库"]'],
    ['memory', null],
    ['community', '.community-action-hint'],
  ]) {
    if (name === 'community') await page.setViewportSize({ width: 1024, height: 740 })
    const viewport = page.viewportSize()
    if (opener) await page.locator(opener).first().evaluate(el => el.click())
    else {
      await pet.click({ button: 'right', force: true })
      await page.getByRole('button', { name: '查看记忆', exact: true }).click()
    }
    const panel = page.locator(name === 'community' ? '.qq-community-window' : '[data-pet-panel="' + name + '"]')
    await panel.waitFor()
    if (name === 'records') assert.equal(await panel.locator('.singers button').count(), 2)
    await page.waitForTimeout(800)
    const start = await pet.boundingBox()
    const x = start.x + start.width / 2
    const y = start.y + start.height * .42
    const end = viewport.width - x
    if (name === 'community') {
      // Overhanging clothes must not capture clicks on the message composer.
      const below = await page.evaluate(([x, y]) =>
        document.elementFromPoint(x, y)?.closest('.nichika-pet') == null,
        [x, start.y + start.height * .78])
      assert.ok(below)
    }
    const focus = await page.evaluateHandle(() => document.activeElement)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(viewport.width / 2, y - 30, { steps: 6 })
    const middle = await pet.boundingBox()
    assert.ok(Math.abs(middle.x + middle.width / 2 - viewport.width / 2) < 2, name + ' missed drag')
    assert.equal(middle.height, start.height)
    await page.mouse.move(end, y, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(350)
    const parked = await pet.boundingBox()
    assert.ok(Math.abs(parked.x + parked.width / 2 - end) < 2, name + ' lost position')
    assert.ok(await panel.isVisible())
    assert.ok(await focus.evaluate(el => el === document.activeElement), name + ' lost focus')
    if (name === 'community') await page.keyboard.press('Escape')
    else await panel.locator('.dialog-default-close, .notebook-close-btn').first().click()
    // The record player drops its panel name while the disc is still moving.
    await page.locator('body > [data-home-dialog], body > .notebook-overlay').waitFor({ state: 'detached' })
    await page.waitForTimeout(450)
    console.log(name, 'drag passed')
  }
  assert.deepEqual(errors, [])
} finally { await browser.close() }
