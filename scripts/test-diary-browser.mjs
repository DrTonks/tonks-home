// Run against a local pnpm dev server. Only synthetic diary entries are read.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const runtime = process.env.PLAYWRIGHT_MODULE_PATH
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright')
const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173').origin
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
const policy = await readFile(new URL('../src/lib/welcomePolicy.ts', import.meta.url), 'utf8')
const version = policy.match(/WELCOME_VERSION\s*=\s*['"]([^'"]+)/)?.[1]
assert.ok(version)

const rows = Array.from({ length: 64 }, (_, i) => '冬天 ' + (i + 1) + ' :laopu:cry:')
const entry = { day: '2026-12-25', content: rows.join('\n'), revision: 1 }
const older = { day: '2026-12-24', content: '昨天', revision: 1 }
const book = { today: entry.day, dates: [entry.day, older.day], entry }

// Sample a blank column to the right of the text, away from the scrollbar.
async function rulePositions(sheet, offset) {
  await sheet.evaluate((el, y) => {
    el.scrollTop = y
  }, offset)
  assert.equal(await sheet.evaluate((el) => el.scrollTop), offset)
  const image = await sheet.screenshot({ caret: 'hide' })
  return sheet.evaluate(async (_, png) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + png
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.height = img.height
    canvas.width = 1
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, -Math.floor(img.width * 0.85), 0)
    const pixels = ctx.getImageData(0, 0, 1, img.height).data
    const paper = pixels[5 * 4] // Row 5 is above the first rule for both offsets.
    const rules = []
    for (let y = 1; y < img.height - 1; y++) {
      if (Math.abs(pixels[y * 4] - paper) > 10) rules.push(y)
    }
    return rules
  }, image.toString('base64'))
}

async function checkPaper(sheet, lineCount) {
  const { height, line } = await sheet.evaluate((el) => ({
    height: el.scrollHeight,
    line: parseFloat(getComputedStyle(el.querySelector('.diary-text') || el).lineHeight),
  }))
  assert.ok(Math.abs(height - lineCount * line) <= 1, 'Inline emoji must not stretch the lines')
  const before = await rulePositions(sheet, 0)
  const after = await rulePositions(sheet, 11)
  assert.ok(before.length >= 4)
  for (const y of before) {
    assert.ok(
      after.some((pos) => Math.abs(pos - (y - 11)) <= 1),
      'Rule did not scroll with text at y=' + y,
    )
  }
}

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] })
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      colorScheme: mobile ? 'dark' : 'light',
      serviceWorkers: 'block',
    })
    await page.route('**/*', (route) => {
      const { origin: host, pathname } = new URL(route.request().url())
      if (host !== origin) return route.abort()
      if (pathname === '/api/diary') return route.fulfill({ json: book })
      if (pathname === '/api/diary/' + older.day) return route.fulfill({ json: older })
      if (pathname === '/api/diary/' + entry.day) return route.fulfill({ json: entry })
      if (/^\/(api|community|music|images)\//.test(pathname) || route.request().method() !== 'GET')
        return route.fulfill({ json: { data: [], items: [], music: [], code: 0 } })
      return route.continue()
    })
    await page.addInitScript((version) => {
      localStorage.setItem('home_expanded', '1')
      localStorage.setItem('welcome_shown_version', version)
      localStorage.setItem('admin_secret', 'local-test-only')
    }, version)
    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    const button = (name) => page.getByRole('button', { name, exact: true })
    await button('打开日记').click()
    const leaf = page.locator('.diary-leaf')
    await leaf.locator('.community-inline-emoji').first().waitFor()
    await checkPaper(leaf, rows.length + 1)
    await button('上一篇日记').click()
    await leaf.getByText(older.content, { exact: true }).waitFor()
    await button('下一篇日记').click()
    await leaf.getByText(older.content, { exact: true }).waitFor({ state: 'detached' })
    assert.equal(await leaf.evaluate((el) => el.scrollTop), 0)
    await button('编辑本页').click()
    await checkPaper(page.locator('#diary-body'), rows.length)
    await button('预览').click()
    await checkPaper(page.locator('.diary-preview'), rows.length)
    await page.close()
    console.log(mobile ? 'Mobile diary passed' : 'Desktop diary passed')
  }
} finally {
  await browser.close()
}
