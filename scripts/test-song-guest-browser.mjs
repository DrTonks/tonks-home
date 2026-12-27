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
  page.on('pageerror', e => errors.push(e.message))
  const song = { filename: 'original.mp3', title: 'Eclipse', artist: 'Aimer', hasLyrics: true }
  const cover = {
    ...song, filename: 'alternate.mp3', artist: '七草日花', versionOf: song.filename, isAiCover: true,
  }
  // The resident waits for a real audio signal. Supply a quiet tone instead
  // of depending on the private MP3 or a particular release's file hash.
  const rate = 8000
  const tone = Buffer.alloc(44 + rate * 30)
  tone.write('RIFF')
  tone.writeUInt32LE(tone.length - 8, 4)
  tone.write('WAVEfmt ', 8)
  tone.writeUInt32LE(16, 16)
  tone.writeUInt16LE(1, 20) // PCM
  tone.writeUInt16LE(1, 22) // mono
  tone.writeUInt32LE(rate, 24)
  tone.writeUInt32LE(rate, 28)
  tone.writeUInt16LE(1, 32)
  tone.writeUInt16LE(8, 34)
  tone.write('data', 36)
  tone.writeUInt32LE(tone.length - 44, 40)
  for (let i = 44; i < tone.length; i++) tone[i] = 128 + 16 * Math.sin(2 * Math.PI * 440 * i / rate)

  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/weather') return route.fulfill({ json: {
      success: true, location: { city: '成都' }, now: { text: '晴', code: 0, temperature: 16 },
      tomorrow: { date: '2026-12-25', text: '晴', code: 0, low: 8, high: 20 },
      cached_at: new Date().toISOString(),
    } })
    if (url.pathname.endsWith('/music/list')) return route.fulfill({ json: { success: true, music: [song, cover] } })
    if (url.pathname === `/music/${song.filename}` || url.pathname === `/music/${cover.filename}`) {
      return route.fulfill({ body: tone, contentType: 'audio/wav' })
    }
    if (url.pathname.includes('/music/lyrics/')) {
      return route.fulfill({ body: '[00:00.00]测试歌词\n[03:54.00]尾声', contentType: 'text/plain' })
    }
    if (/^\/(api|community|music|images)\//.test(url.pathname) || route.request().method() !== 'GET') {
      return route.fulfill({ json: { data: [], items: [], code: 0, music: [] } })
    }
    return route.continue()
  })
  await page.addInitScript(version => {
    localStorage.setItem('pet_active_type', 'static')
    localStorage.setItem('welcome_shown_version', version)
    localStorage.setItem('home_expanded', '1')
  }, version)
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const singer = page.locator('.singers.player button').last()
  const original = page.locator('.singers.player button').first()
  const pet = page.locator('.nichika-pet')
  const guest = page.locator('.song-guest')
  const main = page.locator('.desktop-figure').first()
  const menu = page.locator('.ctx-menu')
  const entry = name => menu.getByRole('button', { name, exact: true })
  async function center() {
    const box = await pet.locator('button.figure').boundingBox()
    return [box.x + box.width * .5, box.y + box.height * .43]
  }
  async function context() {
    await page.mouse.click(...await center(), { button: 'right' })
    await menu.waitFor()
    assert.equal(await entry('聊一聊').count(), 0)
    assert.equal(await entry('视频电话').count(), 0)
    assert.equal(await entry('自由聊天').count(), 1)
  }
  await main.waitFor()
  await singer.waitFor()
  assert.equal(await page.locator('.singers.player button').count(), 2)
  await page.waitForTimeout(1600)
  // The invitation and the resident's first lyric must be visible together.
  const play = page.locator('[aria-label="播放/暂停"]').first()
  const lyrics = page.locator('.lyric-main')
  await play.click()
  await guest.locator('.bubble-text').filter({ hasText: '这首歌' }).waitFor()
  await lyrics.first().waitFor({ timeout: 3500 })
  assert.match(await guest.innerText(), /这首歌/)
  assert.deepEqual(await lyrics.allTextContents(), ['测试歌词'])
  assert.equal(await guest.locator('.lyric-main').count(), 0)
  await singer.click()
  await guest.locator('.lyric-main').waitFor()
  assert.equal(new URL(await page.locator('audio').evaluate(el => el.src)).pathname, '/music/' + cover.filename)
  await page.waitForFunction(() => document.querySelectorAll('.lyric-main').length === 1)
  await original.click()
  await guest.waitFor({ state: 'detached' })
  await lyrics.first().waitFor()
  await play.click()

  // A regular summon belongs in the lower right. Only a new guest starts on the left.
  await page.locator('img[alt="桌宠"]').click({ button: 'right', force: true })
  await entry('唤出七草日花').click()
  await pet.locator('canvas.drawn').waitFor()
  await page.waitForTimeout(750)
  const bounds = await pet.boundingBox()
  assert.ok(Math.abs(bounds.x + bounds.width - page.viewportSize().width) < 1)
  assert.ok(Math.abs(bounds.y + bounds.height - page.viewportSize().height) < 1)
  await context()
  await entry('唤醒普瑞赛斯').click()
  await pet.waitFor({ state: 'detached' })
  await main.waitFor()
  await singer.click()
  await guest.locator('canvas.drawn').waitFor()
  await page.waitForTimeout(780)
  assert.ok(await main.isVisible())
  assert.ok(Math.abs((await guest.boundingBox()).x) < 1)
  await context()
  await entry('今日天气').click()
  await guest.locator('.weather-bubble').waitFor()
  const actor = await pet.locator('canvas').elementHandle()
  const [x, y] = await center()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 260, y - 100, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(420)
  const [left, height] = await center()
  assert.ok(Math.abs(left - x - 260) < 3 && Math.abs(height - y) < 3)
  await context()
  await entry('打开衣橱').click()
  const closet = page.locator('.closet[open]')
  await closet.locator('.mirror canvas.drawn').waitFor()
  // Simulate a track change behind the native dialog. Returning the portrait
  // takes priority over releasing the guest's only canvas.
  await original.evaluate(button => button.click())
  await page.waitForTimeout(1200)
  assert.ok(await actor.evaluate(el => el.isConnected))
  await page.getByRole('button', { name: '关闭衣橱', exact: true }).click()
  await closet.waitFor({ state: 'detached' })
  await guest.waitFor({ state: 'detached', timeout: 3500 })
  assert.ok(await main.isVisible())

  await singer.click()
  await guest.locator('canvas.drawn').waitFor()
  await page.waitForTimeout(720)
  const same = await pet.locator('canvas').elementHandle()
  await play.click()
  await guest.locator('.lyric-main').waitFor()
  await singer.click()
  assert.match(await pet.innerText(), /测试歌词/)
  await context()
  await entry('留在桌面').click()
  await main.waitFor({ state: 'detached' })
  assert.equal(await guest.count(), 0)
  assert.ok(await same.evaluate(el => el.isConnected))
  assert.equal(await pet.count(), 1)
  await context()
  assert.deepEqual((await menu.locator('.ctx-item').allTextContents()).slice(0, 2).map(s => s.trim()),
    ['唤醒普瑞赛斯', '唤出U酱！'])
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'detached' })
  const setAdmin = enabled => page.evaluate(flag => {
    if (flag) localStorage.setItem('admin_secret', 'local-only')
    else localStorage.removeItem('admin_secret')
    window.dispatchEvent(new StorageEvent('storage', { key: 'admin_secret' }))
  }, enabled)
  await setAdmin(true)
  await pet.locator('button.figure').click({ button: 'right', force: true })
  await entry('调试提问').click()
  await menu.waitFor({ state: 'detached' })
  await page.locator('.dev-panel').waitFor()
  await pet.locator('button.figure').click({ button: 'right', force: true })
  await entry('唤醒普瑞赛斯').click()
  await page.locator('.dev-panel').waitFor({ state: 'detached' })
  await setAdmin(false)
  await guest.waitFor()
  assert.ok(await same.evaluate(el => el.isConnected))
  await original.click()
  await guest.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Song guest: drag, wardrobe, lyric priority, menu, canvas reuse and exit passed')
} finally {
  await browser.close()
}
