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
  await page.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.origin !== origin) return route.abort()
    if (/^\/(api|music|community)\//.test(u.pathname)) {
      return route.fulfill({ json: { data: [], items: [], code: 0, music: [] } })
    }
    return route.continue()
  })
  await page.addInitScript(version => {
    localStorage.setItem('pet_active_type', 'nichika')
    localStorage.setItem('home_expanded', '1')
    localStorage.setItem('welcome_shown_version', version)
  }, version)
  // Install the local WebSocket stub before the page initializes.
  let hangups = 0
  let sendCall
  await page.routeWebSocket('**/api/nichika/phone', ws => {
    ws.onMessage(data => {
      if (typeof data !== 'string') return
      assert.equal(JSON.parse(data).ticket, 'local-test-ticket')
      sendCall = packet => ws.send(JSON.stringify(packet))
      sendCall({ type: 'ready', sampleRate: 16000 })
    })
    ws.onClose(() => { hangups++ })
  })
  await page.routeWebSocket('**/api/nichika/chat', ws => {
    ws.onMessage(data => {
      assert.deepEqual(JSON.parse(data), { ticket: 'local-chat-ticket' })
      ws.send(JSON.stringify({ type: 'ready' }))
    })
  })
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const pet = page.locator('.nichika-pet .figure')
  const dialog = page.locator('.closet[open]')
  const menu = async name => {
    await pet.click({ button: 'right', force: true })
    await page.getByRole('button', { name, exact: true }).click()
  }
  await pet.locator('.drawn').waitFor()
  await page.waitForTimeout(680)
  await page.evaluate(() => {
    window.portrait = document.querySelector('.figure .drawn')
    window.gaps = 0
    window.arms = []
    const proto = window.spine.AnimationState.prototype
    // Record what actually plays, including queued relays and idle loops.
    const original = proto.setCurrent
    proto.setCurrent = function(index, current, interrupt) {
      if (index === 0) window.arms.push(current.animation.name)
      return original.call(this, index, current, interrupt)
    }
    function inspect() {
      if (!window.portrait.isConnected || !window.portrait.clientHeight ||
        document.querySelectorAll('.portrait canvas').length !== 1) window.gaps++
      requestAnimationFrame(inspect)
    }
    inspect()
  })
  await menu('移到左侧')
  await page.waitForFunction(() => window.arms.join('/').includes('smile1/arm_down/wait'), null,
    { timeout: 7000 }).catch(async e => {
      console.error('Body animation sequence:', await page.evaluate(() => window.arms))
      throw e
    })
  const dock = await pet.locator('.drawn').boundingBox()
  assert.ok(dock && dock.x < 200)
  await menu('打开衣橱')
  await dialog.locator('.mirror .drawn').waitFor()
  await page.waitForTimeout(65)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await menu('打开衣橱')
  await dialog.locator('.mirror .drawn').waitFor()
  await page.waitForTimeout(650)
  const fitting = await dialog.locator('.mirror .drawn').boundingBox()
  assert.ok(fitting && fitting.x > dock.x + 400)
  await page.getByRole('button', { name: '关闭衣橱', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(await pet.locator('.drawn').boundingBox(), dock)
  assert.equal(await page.evaluate(() => window.gaps), 0)

  // Exercise the real dialog, worklet and teardown. Neither a real device
  // nor a provider connection is used, including in the native-close path.
  await page.route(origin + '/api/nichika/access', route =>
    route.fulfill({ json: { ticket: 'local-test-ticket', seconds: 300 } }))
  await page.route(origin + '/api/nichika/access?mode=chat', route =>
    route.fulfill({ json: { ticket: 'local-chat-ticket', seconds: 300 } }))
  await page.evaluate(() => {
    localStorage.setItem('admin_secret', 'local-test-only')
    window.dispatchEvent(new StorageEvent('storage', { key: 'admin_secret' }))
    window.silentSource = new AudioContext()
    navigator.mediaDevices.getUserMedia = async () => {
      const { stream } = window.silentSource.createMediaStreamDestination()
      window.testMic = stream.getAudioTracks()[0]
      return stream
    }
  })
  const phone = page.locator('dialog.phone-layer')
  // Sample the first paint after Teleport, including the browser's native
  // close path. A restored portrait must not pop in at full opacity.
  const observeReturn = () => page.evaluate(() => {
    window.returnFrames = []
    const dock = document.querySelector('.nichika-pet .dock')
    function sample() {
      if (dock.contains(window.portrait)) {
        const opacity = Number(getComputedStyle(dock).opacity)
        window.returnFrames.push([opacity, window.portrait.getBoundingClientRect().top])
        if (opacity === 1 || window.returnFrames.length >= 120) return
      }
      requestAnimationFrame(sample)
    }
    sample()
  })
  const checkReturn = async () => {
    await page.waitForFunction(() => window.returnFrames.at(-1)?.[0] === 1, null, { timeout: 2500 })
    const frames = await page.evaluate(() => window.returnFrames)
    assert.ok(frames[0][0] < .2 && frames[0][1] > frames.at(-1)[1])
    assert.ok(frames.some(([alpha]) => alpha > 0 && alpha < 1))
    assert.ok(frames.every(([alpha], i) => !i || alpha >= frames[i - 1][0]))
    await page.waitForFunction(top => Math.abs(window.portrait.getBoundingClientRect().top - top) < .1, dock.y)
  }
  // Cancel during the first frame, before the shared canvas can move.
  await menu('视频电话')
  const cancelled = await phone.elementHandle()
  await cancelled.evaluate(dialog => {
    if (!dialog.open || dialog.contains(window.portrait)) throw Error('missed the opening frame')
    window.earlyHandoff = false
    const observer = new MutationObserver(() => {
      if (dialog.contains(window.portrait)) window.earlyHandoff = true
      if (!dialog.isConnected) observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await phone.waitFor({ state: 'detached' })
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.nichika-pet .dock')).opacity === '1')
  assert.equal(await page.evaluate(() => window.earlyHandoff), false)
  for (const how of ['native', 'keyboard']) {
    await observeDeparture(page, '.nichika-pet .dock')
    await menu('视频电话')
    await checkDeparture(page)
    await phone.locator('.stage .drawn').waitFor()
    await phone.getByRole('button', { name: '拨打', exact: true }).click()
    await phone.getByRole('button', { name: '静音', exact: true, disabled: false }).waitFor({ timeout: 6000 })
    assert.equal(await page.evaluate(() => window.testMic.readyState), 'live')
    if (how === 'native') {
      const subtitles = phone.locator('.subtitle')
      const cc = phone.getByRole('button', { name: '字幕', exact: true })
      sendCall({ type: 'thinking', text: '这是我的提问' })
      await page.waitForTimeout(120)
      assert.equal(await subtitles.count(), 0)
      sendCall({ type: 'text', delta: 'おはよう' })
      await subtitles.waitFor()
      assert.equal(await subtitles.innerText(), 'おはよう')
      sendCall({ type: 'done', pose: 'smile1', text: 'おはよう！', translation: '早上好！' })
      await subtitles.getByText('早上好！').waitFor()
      assert.equal(await subtitles.locator('[lang=ja]').innerText(), 'おはよう！')
      await cc.click()
      assert.equal(await subtitles.count(), 0)
      await cc.click()
      await subtitles.waitFor()
      sendCall({ type: 'interrupt' })
      sendCall({ type: 'thinking', text: '换个话题吧' })
      await subtitles.waitFor({ state: 'detached' })
      assert.doesNotMatch(await phone.innerText(), /这是我的提问|换个话题吧/)
    }
    const callStatus = phone.getByRole('button', { name: 'AI 说明' })
    assert.match((await callStatus.innerText()).trim(), /^\d{2}:\d{2}$/)
    await callStatus.click()
    assert.match(await phone.getByRole('tooltip').innerText(), /仅使用麦克风.*Fish Audio/)
    await observeReturn()
    if (how === 'native') {
      await phone.evaluate(dialog => dialog.close())
    } else {
      await page.keyboard.press('Escape')
      assert.equal(await phone.getByRole('button', { name: 'AI 说明' }).getAttribute('aria-expanded'), 'false')
      assert.equal(await page.evaluate(() => window.testMic.readyState), 'live')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    }
    await phone.waitFor({ state: 'detached', timeout: 2500 })
    assert.equal(await page.evaluate(() => window.testMic.readyState), 'ended')
    assert.equal(await pet.locator('.drawn').evaluate(canvas => canvas === window.portrait), true)
    await checkReturn()
  }
  assert.equal(hangups, 2)
  for (const reduced of [false, true]) {
    await menu('自由聊天')
    await phone.locator('.stage .drawn').waitFor()
    const chatStatus = phone.getByRole('button', { name: '在线，AI 说明' })
    await chatStatus.waitFor({ timeout: 5000 })
    assert.equal((await phone.locator('.status').innerText()).trim(), '在线')
    await chatStatus.hover()
    assert.match(await phone.getByRole('tooltip').innerText(), /DeepSeek/)
    await page.mouse.move(0, 0)
    await phone.getByRole('tooltip').waitFor({ state: 'hidden' })
    await phone.getByRole('button', { name: '关闭', exact: true }).focus()
    await page.keyboard.press('Tab')
    await phone.getByRole('tooltip').waitFor()
    await page.keyboard.press('Escape')
    await phone.getByRole('tooltip').waitFor({ state: 'hidden' })
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' })
    await observeReturn()
    await phone.getByRole('button', { name: '关闭', exact: true }).click()
    await phone.waitFor({ state: 'detached', timeout: 2500 })
    if (reduced) {
      await page.waitForFunction(() => window.returnFrames.length)
      assert.equal(await page.evaluate(() => window.returnFrames[0][0]), 1)
    } else await checkReturn()
  }
  // Simulate an action pack arriving after the visitor has already changed
  // poses twice. The delayed pack must resolve only the latest intent.
  const restored = await page.evaluate(async () => {
    const { loadWelcomeActor } = await import('/src/components/layout/welcome/actor.js')
    const { extraMotions } = await import('/src/components/layout/pet/nichikaLife.ts')
    const controller = new AbortController()
    let release
    const ready = new Promise(resolve => { release = resolve })
    const canvas = document.createElement('canvas')
    const actor = await loadWelcomeActor(canvas, controller.signal, undefined, undefined,
      async (hash, signal) => { await ready; return extraMotions(hash, signal) })
    try {
      actor.pose('think2', 'wait')
      actor.pose('smile2', 'smile')
      const start = window.arms.length
      release()
      const until = performance.now() + 4500
      while (performance.now() < until && !window.arms.slice(start).includes('smile2'))
        await new Promise(resolve => setTimeout(resolve, 40))
      return window.arms.slice(start)
    } finally {
      controller.abort()
      actor.dispose()
    }
  })
  assert.ok(restored.includes('smile2') && !restored.includes('think2'), restored.join('/'))
  await page.evaluate(() => window.silentSource.close())
  assert.deepEqual(errors, [])
  console.log('Nichika: arm relay, wardrobe return, double Esc and phone return (call/chat/reduced motion) passed')
} finally { await browser.close() }
