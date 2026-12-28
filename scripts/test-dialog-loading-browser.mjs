// Run with a local Vite server (dev or preview). Never call a production API.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const runtime = process.env.PLAYWRIGHT_MODULE_PATH
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright')
const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173').origin
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const policy = await readFile(new URL('../src/lib/welcomePolicy.ts', import.meta.url), 'utf8')
const version = policy.match(/WELCOME_VERSION\s*=\s*['"]([^'"]+)/)?.[1]
assert.ok(version)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const day = '2026-12-12'
const comment = {
  page: 'about', id: 1, root_id: 1, parent_id: null, nickname: '测试',
  status: 'published', content: '首条留言', created_at: day + 'T00:00:00Z', author_key: 'reader',
}
try {
  for (const desktop of [false, true]) for (const diary of [true, false]) {
    const page = await browser.newPage({
      viewport: desktop ? { width: 1510, height: 900 } : { width: 390, height: 844 },
      hasTouch: !desktop,
    })
    if (desktop) await page.addInitScript(seen => {
      localStorage.setItem('welcome_shown_version', seen)
      localStorage.setItem('home_expanded', '1')
    }, version)
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const reads = []
    const modules = []
    let release
    const blocked = new Promise(resolve => { release = resolve })
    await page.route('**/*', async route => {
      const { origin: host, pathname: path, searchParams } = new URL(route.request().url())
      if (host !== origin) return route.abort()
      // Vite serves the component and its style as separate requests to the same path.
      if (!searchParams.has('type') && /\/(DiaryNotebook|CommunityPanel)(\.vue|-[\w-]+\.js)$/.test(path)) {
        modules.push(route.request().url())
        await blocked
      }
      if (!path.startsWith('/api/')) return route.continue()
      if (path === '/api/diary' || (path.startsWith('/api/blog/community/comments/') || path === '/api/blog/community/feedback')) reads.push(path)
      if (path === '/api/diary') return route.fulfill({ json: {
        dates: [day], today: day, entry: { day, content: '首篇日记', revision: 1 },
      } })
      if (path.endsWith('/comments/about')) return route.fulfill({ json: { success: true, comments: [comment] } })
      if (path.endsWith('/comments/friends')) return route.fulfill({ status: 503, json: {} })
      if (path.endsWith('/feedback')) return // Deliberately stalled until the dialog closes.
      return route.fulfill({ json: { code: 0, posts: [], data: [], items: [] } })
    })
    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    const trigger = page.getByRole('button', { name: diary ? '打开日记' : desktop ? '打开评论' : '评论', exact: true })
    const shell = page.locator(diary ? '.diary-book' : '.qq-community-window')
    await trigger.waitFor()
    assert.deepEqual(modules, [])
    if (desktop) {
      const pending = page.waitForRequest(r => new URL(r.url()).pathname.includes(diary ? 'DiaryNotebook' : 'CommunityPanel'))
      await trigger.hover()
      await pending
    }
    assert.deepEqual(reads, [])
    await trigger.click()
    await shell.getByRole('status').waitFor()
    await shell.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    assert.ok(modules.length > 0)
    const initial = [...reads].sort()
    assert.equal(initial.length, diary ? 1 : 3)
    await shell.locator('.dialog-default-close').click()
    await shell.waitFor({ state: 'detached' })
    await trigger.click()
    await shell.getByRole('status').waitFor()
    await shell.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    const before = await shell.boundingBox()
    release()
    await shell.getByText(diary ? '首篇日记' : '首条留言', { exact: true }).first().waitFor()
    const after = await shell.boundingBox()
    assert.ok(Math.abs(after.y - before.y) < 1, 'dialog moved after loading')
    assert.deepEqual(reads.sort(), [...initial, ...initial].sort())
    const heading = shell.locator(diary ? '[data-diary-title]' : '.qq-shared-header h3').first()
    const body = shell.getByText(diary ? '首篇日记' : '首条留言', { exact: true }).first()
    assert.equal(await heading.evaluate(el => getComputedStyle(el).userSelect), 'none')
    assert.equal(await body.evaluate(el => getComputedStyle(el).userSelect), 'text')
    if (desktop) {
      assert.equal(modules.filter(path => path.includes(diary ? 'DiaryNotebook' : 'CommunityPanel')).length, 1, modules.join(', '))
    } else if (!diary) {
      await page.locator('.mobile-room-tab').nth(1).click()
      await shell.getByRole('alert').waitFor()
      await page.locator('.mobile-room-tab').first().click()
      await shell.getByText('首条留言', { exact: true }).first().waitFor()
    }
    await page.keyboard.press('Escape')
    await shell.waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    await page.close()
    console.log(desktop ? 'Desktop hover' : 'Touch cold open', diary ? 'diary passed' : 'comments passed')
  }
} finally {
  await browser.close()
}
