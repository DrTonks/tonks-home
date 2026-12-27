// Run against a local pnpm dev server. No microphone, provider, or live grant.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const runtime = process.env.PLAYWRIGHT_MODULE_PATH
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright')
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5173').origin
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
const policy = await readFile(new URL('../src/lib/welcomePolicy.ts', import.meta.url), 'utf8')
const version = policy.match(/WELCOME_VERSION\s*=\s*['"]([^'"]+)/)?.[1]
assert.ok(version)
const browser = await chromium.launch({ channel: 'msedge', headless: true, args:
  ['--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--mute-audio'] })

async function testCall(character) {
  const priestess = character === 'priestess'
  const page = await browser.newPage({ viewport: { width: 1440, height: 850 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  const errors = []
  const packets = []
  let socket
  let frames = 0
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.origin !== origin) return route.abort()
    if (u.pathname === '/api/nichika/access') {
      return route.fulfill({ json: { ticket: 'local-ticket', seconds: 300, character } })
    }
    if (/^\/(api|music|community)\//.test(u.pathname))
      return route.fulfill({ json: { data: [], items: [], code: 0, music: [] } })
    return route.continue()
  })
  const send = packet => socket.send(JSON.stringify(packet))
  await page.routeWebSocket('**/api/**', ws => {
    socket = ws
    ws.onMessage(raw => {
      if (typeof raw !== 'string') {
        if (raw.byteLength !== 1280) errors.push('unexpected capture frame')
        frames++
        return
      }
      const packet = JSON.parse(raw)
      packets.push(packet)
      if (packet.ticket === 'local-ticket') send({ type: 'ready', sampleRate: 16000, silenceAware: true })
    })
  })
  await page.addInitScript(({ version, pet }) => {
    localStorage.setItem('pet_active_type', pet)
    localStorage.setItem('welcome_shown_version', version)
    localStorage.setItem('home_expanded', '1')
    navigator.mediaDevices.getUserMedia = async options => {
      if (options.video) throw Error('camera not allowed')
      window.silentSource = new AudioContext()
      window.micOutput = window.silentSource.createMediaStreamDestination()
      const { stream } = window.micOutput
      window.testMic = stream.getAudioTracks()[0]
      return stream
    }
  }, { version, pet: priestess ? 'static' : 'nichika' })
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  const pet = page.locator(priestess ? 'img[alt="桌宠"]' : '.nichika-pet .figure .drawn')
  const button = name => page.getByRole('button', { name, exact: true })
  const phone = page.locator('dialog.phone-layer[open]')
  await pet.waitFor()
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    localStorage.setItem('admin_secret', 'local-only')
    window.dispatchEvent(new StorageEvent('storage', { key: 'admin_secret' }))
  })
  await pet.click({ button: 'right', force: true })
  await button('视频电话').click()
  await phone.locator(priestess ? '.signal.human canvas' : '.stage .drawn').waitFor()
  await page.evaluate(() => {
    // Observe the real rig. Priestess applies face clips directly. Nichika uses tracks.
    window.motions = []
    const proto = window.spine.Animation.prototype
    const apply = proto.apply
    proto.apply = function(...args) {
      if (!window.motions.includes(this.name)) window.motions.push(this.name)
      return apply.apply(this, args)
    }
    const state = window.spine.AnimationState.prototype
    const set = state.setCurrent
    state.setCurrent = function(track, entry, ...args) {
      window.motions.push(entry.animation.name)
      return set.call(this, track, entry, ...args)
    }
  })
  const expectMotion = name => page.waitForFunction(name => window.motions.includes(name), name,
    { timeout: 5000 }).catch(async error => {
    console.error('Expected motion:', name, 'actual:', await page.evaluate(() => window.motions))
    throw error
  })
  const expectPacket = async expected => {
    for (let i = 0; i < 200 && !packets.length; i++) await pause(25)
    assert.deepEqual(packets.shift(), expected, character + ': ' + JSON.stringify(expected))
  }
  await button('拨打').click()
  await button('静音').waitFor()
  await expectPacket({ ticket: 'local-ticket', occasion: 'outgoing' })
  await expectPacket({ type: 'presence', muted: false, hidden: false })
  send({ type: 'thinking' })
  await expectMotion(priestess ? 'expr_focus' : 'think1')
  send({ type: 'done', pose: 'smile1', text: 'おはよう', translation: '早上好' })
  await phone.getByText('早上好').waitFor()
  // A half-second packet plus the cold buffer cannot drain instantly.
  const started = Date.now()
  const samples = Buffer.from(new Int16Array(8000).fill(2500).buffer)
  socket.send(samples)
  send({ type: 'playback_end', replyId: 'r0' })
  await expectPacket({ type: 'played', replyId: 'r0' })
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 500, 'acknowledged before device drain')
  assert.ok(frames > 0)
  await page.evaluate(() => { window.motions = [] })
  send({ type: 'quiet' })
  await expectMotion(priestess ? 'expr_doubt' : 'think1')
  send({ type: 'listening' })
  await expectMotion(priestess ? 'expr_bright' : 'yes')
  // A synthetic, amplitude-modulated phrase followed by a real PCM pause.
  // Route it only into the mock microphone. The test never records or calls out.
  await page.evaluate(async () => {
    const ctx = window.silentSource
    await ctx.resume()
    window.motions = []
    const phrase = ctx.createBuffer(1, Math.floor(3.2 * ctx.sampleRate), ctx.sampleRate)
    const samples = phrase.getChannelData(0)
    for (let i = 0; i < samples.length; i++) {
      const t = i / ctx.sampleRate
      samples[i] = (.2 + .09 * Math.cos(2 * Math.PI * 5 * t)) * Math.sin(2 * Math.PI * 220 * t)
    }
    const source = ctx.createBufferSource()
    source.buffer = phrase
    source.connect(window.micOutput)
    source.start()
  })
  await expectMotion(priestess ? 'expr_focus' : 'eye_right')
  assert.deepEqual(packets, [])
  await button('静音').click()
  await expectPacket({ type: 'presence', muted: true, hidden: false })
  assert.equal(await page.evaluate(() => window.testMic.enabled), false)
  await button('恢复').click()
  await expectPacket({ type: 'presence', muted: false, hidden: false })
  await page.evaluate(() => {
    Object.defineProperty(window.testMic, 'muted', { configurable: true, value: true })
    window.testMic.dispatchEvent(new Event('mute'))
  })
  await expectPacket({ type: 'presence', muted: true, hidden: false })
  await page.evaluate(() => {
    delete window.testMic.muted
    window.testMic.dispatchEvent(new Event('unmute'))
  })
  await expectPacket({ type: 'presence', muted: false, hidden: false })
  for (const hidden of [true, false]) {
    await page.evaluate(hide => {
      if (hide) Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      else delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    await expectPacket({ type: 'presence', muted: false, hidden })
  }
  send({ type: 'thinking', followup: true })
  send({ type: 'text', delta: 'あのね' })
  await phone.getByText('あのね', { exact: true }).waitFor()
  assert.doesNotMatch(await phone.innerText(), /おはよう|早上好/)
  socket.send(samples)
  send({ type: 'playback_end', replyId: 'r1' })
  await page.evaluate(() => { window.motions = [] })
  send({ type: 'interrupt' })
  send({ type: 'listening' })
  await expectMotion(priestess ? 'expr_focus' : 'surp1')
  await phone.locator('.subtitle').waitFor({ state: 'detached' })
  await page.waitForTimeout(950)
  assert.deepEqual(packets, [])
  await button('挂断').click()
  await phone.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.testMic.readyState), 'ended')
  await page.evaluate(() => window.silentSource.close())
  await page.close()
  assert.deepEqual(errors, [])
  console.log(character, 'drain ms', elapsed, 'synthetic mic frames', frames, 'quiet/listen/cadence/mute/interrupt/cleanup passed')
}

try {
  await testCall('nichika')
  await testCall('priestess')
} finally { await browser.close() }
