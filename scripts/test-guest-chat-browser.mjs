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
const browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 850 } })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const tickets = []
  const requests = []
  const sockets = []
  const quotaNotice = '当前网络今天的聊天次数已用完，明天再来吧。每天北京时间零点重置。'
  const longReply = '今天过得怎么样？\n'.repeat(18) + '你好呀。'
  let remaining = 2
  await page.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/api/nichika/')) {
      const headers = await req.allHeaders()
      const character = url.searchParams.get('character')
      tickets.push({ method: req.method(), path: url.pathname, mode: url.searchParams.get('mode'),
        character, visitor: headers['x-visitor-id'], secret: headers['x-admin-secret'], cookies: headers.cookie })
      if (!remaining) return route.fulfill({ status: 429, json: { code: 'daily_limit', message: quotaNotice } })
      return route.fulfill({ json: { ticket: 'local-' + character, character, limit: 5, remaining } })
    }
    if (/^\/(api|music|community)\//.test(url.pathname)) {
      return route.fulfill({ json: { data: [], items: [], code: 0, music: [] } })
    }
    return route.continue()
  })
  await page.routeWebSocket('**/api/nichika/*', ws => {
    sockets.push(new URL(ws.url()).pathname)
    const send = packet => ws.send(JSON.stringify(packet))
    ws.onMessage(raw => {
      const message = JSON.parse(raw)
      requests.push(message)
      if (message.ticket) send({ type: 'ready', remaining })
      else {
        send({ type: 'text', delta: '你好' })
        send({ type: 'done', text: longReply, pose: 'smile3', remaining: --remaining })
        if (!remaining) send({ type: 'end', code: 'daily_limit', message: quotaNotice, remaining })
      }
    })
  })
  await page.addInitScript(version => {
    const nichika = location.search.includes('nichika')
    localStorage.setItem('pet_active_type', nichika ? 'nichika' : 'static')
    localStorage.setItem('theme', nichika ? 'dark' : 'light')
    localStorage.setItem('welcome_shown_version', version)
    localStorage.setItem('home_expanded', '1')
    window.micCount = 0
    navigator.mediaDevices.getUserMedia = async () => {
      window.micCount++
      throw Error('guest chat must not request access to the microphone')
    }
  }, version)
  const phone = page.locator('dialog.phone-layer[open]')
  const button = name => page.getByRole('button', { name, exact: true })
  const draft = phone.getByRole('textbox')
  const send = button('发送')
  for (const character of ['priestess', 'nichika', 'priestess']) {
    const nichika = character === 'nichika'
    const left = remaining
    const n = tickets.length
    await page.goto(origin + '/?' + character, { waitUntil: 'domcontentloaded' })
    const pet = page.locator(nichika ? '.nichika-pet .figure' : 'img[alt="桌宠"]')
    await pet.waitFor()
    await page.waitForTimeout(1800)
    await pet.click({ button: 'right', force: true })
    await button('自由聊天').waitFor()
    assert.equal(await button('视频电话').count(), 0)
    assert.equal(await button('模型余额').count(), 0)
    assert.equal(tickets.length, n)
    await button('自由聊天').click()
    await phone.waitFor()
    assert.equal(await draft.getAttribute('maxlength'), '200')
    if (left) {
      await button('在线，AI 说明').hover()
      const details = phone.getByRole('tooltip')
      await details.waitFor()
      assert.match(await details.textContent(), /共用访客额度/)
      assert.equal(await phone.locator('.quota b').textContent(), String(left))
      await draft.fill('测'.repeat(210))
      assert.equal((await draft.inputValue()).length, 200)
      await draft.fill('一行')
      await draft.press('Shift+Enter')
      await draft.press('a')
      assert.equal(await draft.inputValue(), '一行\na')
      assert.equal(await phone.getByRole('log').locator('p.mine').count(), 0)
      await draft.fill('你好')
      await send.click()
      const log = phone.getByRole('log')
      await log.getByText(longReply, { exact: true }).waitFor()
      if (left === 1) await phone.getByRole('alert').waitFor()
      const box = await log.evaluate(el => {
        const remaining = el.scrollHeight - el.clientHeight - el.scrollTop
        const width = getComputedStyle(el, '::-webkit-scrollbar').width
        el.scrollTop = 0
        return { remaining, width, scrollable: el.scrollHeight > el.clientHeight, top: el.scrollTop }
      })
      assert.equal(box.width, '4px')
      assert.ok(box.scrollable && box.remaining <= 1)
      assert.equal(box.top, 0)
    }
    if (left <= 1) {
      await phone.getByRole('alert').waitFor()
      assert.equal(await phone.getByRole('alert').textContent(), quotaNotice)
      assert.ok(await send.isDisabled())
      assert.ok(!await draft.isEditable())
      if (left) assert.equal(await phone.getByRole('log').locator('p').count(), 2)
    } else assert.equal(await phone.locator('.quota b').textContent(), String(left - 1))
    assert.equal(tickets.length, n + 1)
    assert.match(tickets[0].visitor, /^[a-f0-9]{32}$/)
    assert.deepEqual(tickets.at(-1), { method: 'POST', path: '/api/nichika/guest-access',
      mode: 'chat', character, visitor: tickets[0].visitor, secret: undefined, cookies: undefined })
    await button('关闭').click()
    await phone.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => window.micCount), 0)
  }
  assert.deepEqual(sockets, ['/api/nichika/guest-chat', '/api/nichika/guest-chat'])
  assert.deepEqual(requests, [{ ticket: 'local-priestess' }, { text: '你好' }, { ticket: 'local-nichika' }, { text: '你好' }])
  assert.deepEqual(errors, [])
  console.log('Guest chat passed: both characters, shared daily limit, final reply, blocked reopen, no admin access or mic')
} finally {
  await browser.close()
}
