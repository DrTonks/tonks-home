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
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 850 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const grants = []
  const exchanges = []
  await page.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.origin !== origin) return route.abort()
    if (u.pathname === '/api/nichika/access') {
      const mode = u.searchParams.get('mode')
      grants.push([u.searchParams.get('character'), mode])
      return route.fulfill({ json: { ticket: 'local-' + mode, seconds: 300, character: 'priestess' } })
    }
    if (/^\/(api|music|community)\//.test(u.pathname)) {
      return route.fulfill({ json: { data: [], items: [], code: 0, music: [] } })
    }
    return route.continue()
  })
  await page.routeWebSocket('**/api/nichika/*', ws => {
    const send = packet => ws.send(JSON.stringify(packet))
    ws.onMessage(raw => {
      if (typeof raw !== 'string') return
      const msg = JSON.parse(raw)
      exchanges.push(msg)
      if (msg.ticket) {
        send({ type: 'ready', sampleRate: 16000 })
        if (msg.ticket === 'local-phone') send({ type: 'done', pose: 'wait', text: '聞こえる？', translation: '听得见吗？' })
      } else if (msg.text) {
        send({ type: 'text', delta: '我听' })
        send({ type: 'done', text: '我听到了。', pose: 'smile3' })
      }
    })
  })
  await page.addInitScript(version => {
    localStorage.setItem('pet_active_type', 'static')
    localStorage.setItem('welcome_shown_version', version)
    localStorage.setItem('home_expanded', '1')
    const now = new Date()
    const offeredDay = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
    localStorage.setItem('nichika_call_invites_v1', JSON.stringify({ offeredDay, songs: [] }))
    window.micCount = 0
    navigator.mediaDevices.getUserMedia = async options => {
      if (options.video) throw Error('camera not allowed')
      window.micCount++
      window.audio = new AudioContext()
      const { stream } = window.audio.createMediaStreamDestination()
      window.track = stream.getAudioTracks()[0]
      return stream
    }
  }, version)
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const pet = page.locator('img[alt="桌宠"]')
  const button = name => page.getByRole('button', { name, exact: true })
  const menu = async () => {
    await pet.click({ button: 'right', force: true })
    await page.locator('.ctx-menu').waitFor({ timeout: 5000 })
  }
  const phone = page.locator('dialog.phone-layer[open]')
  const closed = () => phone.waitFor({ state: 'detached', timeout: 3000 })
  const micCount = () => page.evaluate(() => window.micCount)
  await pet.waitFor()
  await page.waitForTimeout(1800)
  await menu()
  assert.equal(await button('视频电话').count(), 0)
  assert.equal(await button('自由聊天').count(), 0)
  assert.deepEqual(grants, [])
  await page.mouse.click(12, 12)
  await page.evaluate(() => {
    localStorage.setItem('admin_secret', 'local-only')
    window.dispatchEvent(new StorageEvent('storage', { key: 'admin_secret' }))
  })
  await menu()
  await button('自由聊天').click()
  await phone.locator('textarea').fill('听得到吗？')
  await button('发送').click()
  await phone.getByText('我听到了。').waitFor()
  const feet = await phone.locator('.signal .figure').boundingBox()
  const sheet = await phone.locator('.chat-sheet').boundingBox()
  assert.ok(feet.y + feet.height < sheet.y, 'chat sheet covers the portrait')
  await page.keyboard.press('Escape')
  await closed()
  for (const action of ['拒接', '接听']) {
    await menu()
    await button('视频电话').click()
    await button('预览来电').click()
    await phone.getByText('接收到未知信号').waitFor()
    assert.equal(await phone.locator('.signal img').count(), 0)
    assert.equal(await micCount(), 0)
    await button(action).click()
    if (action === '接听') {
      await phone.getByText('听得见吗？').waitFor()
      await phone.locator('.signal.live .figure').waitFor()
      assert.equal(await micCount(), 1)
      await button('静音').click()
      await button('恢复').waitFor()
      await button('挂断').click()
    }
    await closed()
  }
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended')
  await page.evaluate(() => window.audio.close())
  assert.deepEqual(grants, ['chat', 'phone', 'phone'].map(mode => ['priestess', mode]))
  assert.deepEqual(exchanges, [{ ticket: 'local-chat' }, { text: '听得到吗？' }, { ticket: 'local-phone', occasion: 'signal' }])
  assert.deepEqual(errors, [])
  console.log('Priestess: guest gating, chat, unknown signal, decline, acceptance, captions and microphone release passed')
} finally { await browser.close() }
