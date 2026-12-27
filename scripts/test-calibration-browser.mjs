// Run only on a local Vite server. No real login, music or task mutation.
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
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] })

async function check(admin, theme) {
  const jobs = ['available', 'review', 'active', 'failed', 'disabled', 'pending', 'working', 'waiting',
    ...Array(18).fill('available')].map((status, i) => ({
    filename: 'job' + i + '.wav', title: i < 2 ? '同一首歌' : '曲目 ' + i,
    artist: '歌手 ' + i, status, version: i.toString(16).padStart(32, '0'), frameCount: 600,
  }))
  const page = await browser.newPage({ viewport: { width: 1320, height: 810 }, colorScheme: theme, serviceWorkers: 'block' })
  const issues = []
  page.on('pageerror', error => issues.push(error.message))
  page.setDefaultTimeout(7000)
  const requests = []
  const changes = []
  let conflict = false
  let denied = false
  let fetches = 0
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname
    requests.push(path)
    if (path === '/api/music/list') {
      fetches++
      return route.fulfill({ json: { success: true, music: [{ filename: 'job0.wav', title: '同一首歌', artist: '歌手 0' }] } })
    }
    if (path === '/api/music/calibration') {
      if (!admin || request.method() !== 'POST' || request.headers()['x-admin-secret'] !== 'mock' || url.search) {
        issues.push('unexpected calibration request')
        return route.fulfill({ status: 403 })
      }
      const payload = request.postDataJSON()
      if (denied) return route.fulfill({ json: { success: false, code: 'not authorized' } })
      if (payload.action === 'list') return route.fulfill({ json: { success: true, jobs } })
      const job = jobs.find(j => j.filename === payload.filename)
      if (!job || payload.version !== job.version) issues.push('wrong version or recording')
      changes.push(payload.action)
      if (conflict) return route.fulfill({ json: { success: false, code: 'conflict' } })
      await new Promise(resolve => setTimeout(resolve, 140))
      job.status = { approve: 'active', disable: 'disabled', retry: 'pending', enqueue: 'pending' }[payload.action]
      job.version = (100 + changes.length).toString(16).padStart(32, '0')
      return route.fulfill({ json: { success: true, status: job.status, version: job.version } })
    }
    if (/^\/(api|community|music|images)\//.test(path) || request.method() !== 'GET')
      return route.fulfill({ json: { code: 0, data: [], music: [], items: [] } })
    return route.continue()
  })
  await page.addInitScript(({ version, admin, theme }) => {
    localStorage.setItem('welcome_shown_version', version)
    localStorage.setItem('home_expanded', '1')
    localStorage.setItem('pet_active_type', 'static')
    localStorage.setItem('theme', theme)
    if (admin) localStorage.setItem('admin_secret', 'mock')
  }, { version, admin, theme })
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const panel = page.locator('.record-calibration')
  const row = i => panel.locator('li').filter({ has: page.getByText('歌手 ' + i, { exact: true }) })
  try {
    await page.goto(origin, { waitUntil: 'domcontentloaded' })
    await button('打开曲库').click({ timeout: 25000 })
    await page.locator('.tracks li').first().waitFor()
    const entry = button('歌词校准')
    assert.equal(await entry.count(), Number(admin))
    assert.ok(!requests.some(s => /MusicCalibrationDialog|\/music\/calibration/.test(s)))
    if (!admin) return
    await entry.click()
    await row(0).waitFor()
    assert.equal(await panel.locator('li').count(), jobs.length)
    assert.ok(await panel.locator('ul').evaluate(el => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop > 0 && el.clientWidth === el.scrollWidth
    }))
    assert.equal(await row(7).getByRole('button').count(), 0)
    const search = panel.getByRole('searchbox')
    await search.fill('同一首歌')
    assert.equal(await panel.locator('li').count(), 2)
    const initial = fetches
    await button('申请校准', row(0)).click()
    await row(0).getByText('排队中').waitFor()
    assert.equal(fetches, initial + 1)
    await button('复核', row(1)).click()
    assert.ok(await button('确认启用').isDisabled())
    await panel.getByRole('checkbox').check()
    await button('取消').click()
    assert.deepEqual(changes, ['enqueue'])
    await button('复核', row(1)).click()
    assert.ok(await button('确认启用').isDisabled())
    await panel.getByRole('checkbox').check()
    await button('确认启用').click()
    assert.ok(await button('提交中…').isDisabled())
    await button('撤回', row(1)).click()
    await button('取消').click()
    assert.deepEqual(changes, ['enqueue', 'approve'])
    await button('撤回', row(1)).click()
    await button('确认停用').click()
    await button('重试', row(1)).click()
    await row(1).getByText('排队中').waitFor()
    assert.deepEqual(changes, ['enqueue', 'approve', 'disable', 'retry'])
    await search.fill('')
    conflict = true
    await button('重试', row(3)).click()
    await panel.getByRole('alert').waitFor()
    assert.match(await panel.getByRole('alert').innerText(), /已更新/)
    assert.equal(await panel.locator('li').count(), 0)
    denied = true
    await button('刷新', panel).click()
    await panel.getByText(/登录已失效/).waitFor()
    denied = false
    await button('刷新', panel).click()
    await row(1).waitFor()
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached' })
    await entry.click()
    await row(1).waitFor()
    await page.evaluate(() => {
      localStorage.removeItem('admin_secret')
      window.dispatchEvent(new StorageEvent('storage', { key: 'admin_secret' }))
    })
    await panel.waitFor({ state: 'detached' })
    await entry.waitFor({ state: 'detached' })
  } finally {
    await page.close()
    assert.deepEqual(issues, [])
  }
  console.log('Calibration panel', theme, 'OK')
}

try {
  await check(false, 'light')
  await check(true, 'light')
  await check(true, 'dark')
} finally {
  await browser.close()
}
