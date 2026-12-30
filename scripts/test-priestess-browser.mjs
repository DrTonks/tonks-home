// Run against a local pnpm dev server. The throwaway context only uses local assets.
import assert from 'node:assert/strict'
import { observeDeparture, checkDeparture } from './phone-transition-check.mjs'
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
  const portraits = []
  const texturePath = '/assets/priestess/sheet.webp'
  let failSheet = false
  let releaseReady
  const firstAnswer = new Promise(resolve => { releaseReady = resolve })
  await page.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.origin !== origin) return route.abort()
    if (u.pathname.startsWith('/assets/priestess/')) {
      portraits.push(u.pathname)
      if (failSheet && u.pathname === texturePath) return route.abort()
    }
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
    ws.onMessage(async raw => {
      if (typeof raw !== 'string') return
      const msg = JSON.parse(raw)
      exchanges.push(msg)
      if (msg.ticket) {
        if (msg.ticket === 'local-phone') await firstAnswer
        send({ type: 'ready', sampleRate: 16000 })
        if (msg.ticket === 'local-phone') send({ type: 'done', pose: 'wait', text: '聞こえる？', translation: '听得见吗？' })
      } else if (msg.text) {
        send({ type: 'text', delta: '我听' })
        send({ type: 'done', text: '我听到了。', pose: 'smile3' })
      }
    })
  })
  await page.addInitScript(version => {
    // Reserve this test for the incoming call and the explicit preview.
    sessionStorage.setItem('tonks:priestess:portrait-entry', '1')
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
  async function checkHuman(phase) {
    const canvas = phone.locator(`.signal.human.${phase} canvas`)
    await canvas.waitFor({ timeout: 9000 })
    assert.equal(await canvas.count(), 1)
    assert.ok(await canvas.evaluate(c => c.width > 1 && c.height > 1), 'portrait has no drawing surface')
  }
  async function checkUnknown(phase) {
    await phone.locator(`.signal.unknown.${phase} .echo`).waitFor()
    assert.equal(await phone.locator('.signal img, .signal canvas, .signal.human').count(), 0)
  }
  async function observeReturn() {
    await pet.evaluate(image => {
      const dock = image.closest('.desktop-figure')
      const root = dock.closest('[inert]')
      if (!root) throw Error('phone must suspend the desktop pet')
      window.returnFrames = []
      function sample() {
        const style = getComputedStyle(dock)
        const opacity = Number(style.opacity) * Number(getComputedStyle(root).opacity)
        if (!root.inert) {
          window.returnFrames.push(opacity)
          if (opacity === 1 || window.returnFrames.length > 150) return
        }
        requestAnimationFrame(sample)
      }
      sample()
    })
  }
  async function closed(reduced = false) {
    await phone.waitFor({ state: 'detached', timeout: 3000 })
    assert.equal(await page.locator('.phone-layer .signal canvas').count(), 0)
    await page.waitForFunction(() => window.returnFrames.at(-1) === 1, null, { timeout: 2500 })
    const frames = await page.evaluate(() => window.returnFrames)
    if (reduced) assert.deepEqual(frames, [1])
    else {
      assert.ok(frames[0] < .2, 'portrait popped back at full opacity')
      assert.ok(frames.some(a => a > 0 && a < 1), 'missing portrait fade')
      assert.ok(frames.every((a, i) => !i || a >= frames[i - 1]))
    }
  }
  const micCount = () => page.evaluate(() => window.micCount)
  await pet.waitFor()
  await page.waitForTimeout(1800)
  await menu()
  assert.equal(await button('视频电话').count(), 0)
  assert.equal(await button('自由聊天').count(), 1)
  assert.equal(await button('模型余额').count(), 0)
  assert.deepEqual(grants, [])
  assert.deepEqual(portraits, [], 'pixel desktop loaded the human portrait')
  await page.mouse.click(12, 12)
  // Use the real 12s return-visit invitation. The dev preview starts in dial
  // mode so it cannot prove that a cold incoming call keeps the caller secret.
  await page.evaluate(() => {
    localStorage.setItem('nichika_call_invites_v1', JSON.stringify({ lastSeen: Date.now() - 15 * 86400000, songs: [] }))
    document.dispatchEvent(new Event('mouseleave'))
    localStorage.setItem('admin_secret', 'local-only')
    window.dispatchEvent(new StorageEvent('storage', { key: 'admin_secret' }))
  })
  await phone.getByText('接收到未知信号').waitFor({ timeout: 29000 })
  await checkUnknown('incoming')
  assert.equal(await micCount(), 0)
  assert.deepEqual(portraits, [], 'incoming call fetched the portrait before acceptance')
  await button('接听').click()
  await checkUnknown('opening')
  await page.waitForFunction(() => window.track?.readyState === 'live', null, { timeout: 5000 })
  assert.deepEqual(portraits, [], 'opening the microphone must not reveal the caller')
  releaseReady()
  await phone.getByText('听得见吗？').waitFor()
  await checkHuman('live')
  for (const file of [texturePath, '/assets/priestess/data.json', '/assets/priestess/web.atlas'])
    assert.ok(portraits.includes(file), `missing portrait resource: ${file}`)
  await observeReturn()
  await button('挂断').click()
  await closed()
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended')
  await page.evaluate(() => window.audio.close())
  assert.deepEqual(grants.shift(), ['priestess', 'phone'])
  const first = exchanges.shift()
  assert.equal(first.ticket, 'local-phone')
  assert.ok(first.occasion && first.occasion !== 'outgoing')
  await menu()
  await observeDeparture(page, '.desktop-figure')
  await button('自由聊天').click()
  await checkDeparture(page)
  await checkHuman('chat')
  await phone.locator('textarea').fill('听得到吗？')
  await button('发送').click()
  await phone.getByText('我听到了。').waitFor()
  const portrait = await phone.locator('.signal.human.chat canvas').boundingBox()
  const sheet = await phone.locator('.chat-sheet').boundingBox()
  // The lower edge is deliberately behind the chat sheet. Keep the whole
  // head and the collar (upper 72% of the cropped rig) above it.
  assert.ok(portrait.y + portrait.height * .72 < sheet.y, 'chat sheet covers her face')
  await observeReturn()
  await page.keyboard.press('Escape')
  await closed()
  // Take the call from a real seat. The phone must not replay the initial
  // drop or discard the perch, even if the desktop portrait is invisible.
  const seat = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-pet-stop] .region-inner.visible .card-3d'))
    const edge = cards.map(c => c.getBoundingClientRect()).find(r => r.top > 300 && r.width > 140)
    if (!edge) throw Error('missing seat')
    return { x: edge.x + edge.width / 2, y: edge.top }
  })
  const body = page.locator('[data-pet-layer] > .fixed:has(.desktop-figure)')
  const pos = await body.boundingBox()
  await page.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2)
  await page.mouse.down()
  await page.mouse.move(seat.x, seat.y - pos.height / 2 + 12, { steps: 10 })
  await page.mouse.up()
  const sitting = page.locator('.desktop-figure .pet-breathe.sitting:not(.rising)')
  await sitting.waitFor({ timeout: 3000 })
  const seated = await body.boundingBox()
  for (const action of ['拒接', '接听']) {
    await menu()
    await button('视频电话').click()
    await button('预览来电').click()
    await phone.getByText('接收到未知信号').waitFor()
    await checkUnknown('incoming')
    assert.equal(await micCount(), 1)
    if (action === '拒接') await observeReturn()
    await button(action).click()
    if (action === '接听') {
      await phone.getByText('听得见吗？').waitFor()
      await checkHuman('live')
      assert.equal(await micCount(), 2)
      await button('静音').click()
      await button('恢复').waitFor()
      await observeReturn()
      await button('挂断').click()
    }
    await closed()
    assert.equal(await sitting.count(), 1)
    assert.deepEqual(await body.boundingBox(), seated)
  }
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended')
  await page.evaluate(() => window.audio.close())
  assert.deepEqual(grants, ['chat', 'phone', 'phone'].map(mode => ['priestess', mode]))
  assert.deepEqual(exchanges, [{ ticket: 'local-chat' }, { text: '听得到吗？' }, { ticket: 'local-phone', occasion: 'signal' }])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await menu()
  await button('视频电话').click()
  await phone.waitFor()
  await observeReturn()
  await phone.evaluate(dialog => dialog.close())
  await closed(true)
  // The local preview should also work from a seat without spending the
  // random cameo, moving the pixel instance or sending any new messages.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await menu()
  await button('预览人形彩蛋').click()
  await page.locator('.signal-visit.shown canvas').waitFor({ timeout: 9000 })
  assert.equal(await body.evaluate(el => el.inert), true)
  assert.equal(await page.evaluate(() => sessionStorage.getItem('tonks:priestess:portrait-shown')), null)
  assert.equal(await page.evaluate(() => localStorage.getItem('tonks:priestess:meetings')), null)
  const portraitPet = page.locator('.signal-visit.shown')
  const touch = portraitPet.locator('.touch-area')
  await portraitPet.locator('.pet-bubble .bubble-text').waitFor()
  const head = await touch.boundingBox()
  const voice = await portraitPet.locator('.pet-bubble').boundingBox()
  assert.ok(voice.y < head.y + head.height * .35, 'speech is below the face')
  const poke = (y, button = 'left') => page.mouse.click(head.x + head.width * .5, head.y + head.height * y, { button })
  await poke(.1)
  await portraitPet.getByText(/头发要乱了/).waitFor()
  // Wait out the repeated-poke reaction before testing the artwork hit areas.
  await page.waitForTimeout(2500)
  await page.mouse.click(head.x + head.width * .34, head.y + head.height * .48)
  await portraitPet.getByText(/工作证上的照片/).waitFor({ timeout: 3000 })
  await page.waitForTimeout(2500)
  await page.mouse.click(head.x + head.width * .66, head.y + head.height * .8)
  await portraitPet.getByText(/箱子里的东西/).waitFor({ timeout: 3000 })
  await poke(.35, 'right')
  await button('再陪我一会儿').click()
  await portraitPet.getByText(/你慢慢来/).waitFor()
  await poke(.4, 'right')
  await button('查看记忆').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.ctx-menu').waitFor({ state: 'detached' })
  await button('变回像素形态').click()
  await page.locator('.signal-visit').waitFor({ state: 'detached', timeout: 3000 })
  assert.equal(await body.evaluate(el => el.inert), false)
  assert.deepEqual(await body.boundingBox(), seated)
  assert.equal(await sitting.count(), 1)
  // Start a fresh document so the previous portrait cache cannot mask an
  // unavailable texture. The pixel fallback must still support a complete turn.
  failSheet = true
  await page.reload({ waitUntil: 'domcontentloaded' })
  await pet.waitFor()
  await page.waitForTimeout(1800)
  await menu()
  await Promise.all([
    page.waitForEvent('requestfailed', {
      predicate: r => new URL(r.url()).pathname === texturePath, timeout: 9000,
    }),
    button('自由聊天').click(),
  ])
  await phone.locator('textarea').fill('听得到吗？')
  await button('发送').click()
  await phone.getByText('我听到了。').waitFor()
  await phone.locator('.signal.chat .figure img').waitFor()
  assert.equal(await phone.locator('.signal.human').count(), 0)
  await observeReturn()
  await page.keyboard.press('Escape')
  await closed()
  assert.deepEqual(errors, [])
  console.log('Priestess: guest gating, lazy portrait, unknown signal, chat, calls, transitions and pixel fallback passed')
} finally { await browser.close() }
