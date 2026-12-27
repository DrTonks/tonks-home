import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const runtime = process.env.PLAYWRIGHT_MODULE_PATH
const { chromium } = await import(runtime ? pathToFileURL(runtime).href : 'playwright')
const base = new URL(process.argv[2] || 'http://127.0.0.1:5173').origin
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname))
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--mute-audio', '--enable-unsafe-swiftshader'],
})
// Run on a local dev or preview server. Never send credentials or start a real song.
const issues = []
const song = {
  filename: 'sample.wav',
  durationSeconds: 55,
  title: '世界上的另一个我',
  artist: '阿肆, 郭采洁',
  hasLyrics: true,
  hasLipSync: true,
  hasCover: true,
}
const version = {
  ...song,
  filename: 'cover.wav',
  durationSeconds: 53,
  versionOf: song.filename,
  artist: '七草日花, 阿肆',
  isAiCover: true,
}
song.lyricsVersion = 'a'.repeat(32)
const music = [song, version, { filename: 'other.wav', title: '小半', artist: '陈粒' }]
const today = '2026-12-25'
const entry = { day: today, content: '测试日记，圣诞快乐。', revision: 1 }
const mock = {
  '/api/query': {
    success: true,
    status: 1,
    timestamp: Date.now() / 1000,
    info: { id: 1, name: 'VSCode 编辑器', color: 'awake', desc: '写点新东西。' },
  },
  '/api/blog-posts': {
    success: true,
    posts: [
      {
        title: '开发日志（五）· 对对口型走走路',
        link: 'https://blog.tonks.top/post/',
        date: '2026-12-12',
        category: '代码写作',
      },
    ],
    featuredProject: { title: '主页项目', startDate: today },
    featuredTimeline: { title: '时光记录', startDate: today },
  },
  '/api/music/list': { success: true, music },
  '/api/diary': { dates: [today], today, entry },
}
// Generate a silent 50-second WAV so the real browser can play, switch and seek offline.
const wav = Buffer.alloc(44 + 8000 * 2 * 50)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(8000, 24)
wav.writeUInt32LE(16000, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)
const forbidden =
  /\/layout\/pet\/|\/src\/(?:api\/petAi|lib\/lip-sync|composables\/usePet|stores\/petEnv)|\/assets\/(?:pet|nichika|priestess|live2d)|\/(?:spine|DesktopPet|Live2DPet|SpinePet|PetSwitcher|WelcomeDialog|pixi-vendor|mediapipe|echarts-vendor)|\.moc3|\/api\/(?:music\/(?:lyrics|mouth)|nichika)|\.(?:bin|atlas|skel)$|\/live2d\//i
async function check(
  width,
  height,
  theme,
  {
    interact = false,
    deepLink = false,
    volume = '0',
    blockedMethod,
    expectedVolume = Number(volume),
  } = {},
) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    colorScheme: theme,
  })
  page.setDefaultTimeout(7500)
  const requests = []
  let failOnce = interact
  page.on('pageerror', (e) => {
    console.error(e)
    issues.push(e.message)
  })
  // Vue production builds can report an uncaught storage error through console.error.
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Volume unavailable')) {
      issues.push(message.text())
    }
  })
  await page.addInitScript(
    ({ theme, volume, blockedMethod }) => {
      localStorage.setItem('theme', theme)
      localStorage.setItem('home_expanded', '1')
      localStorage.setItem('music_volume', volume)
      if (blockedMethod) {
        const original = Storage.prototype[blockedMethod]
        Storage.prototype[blockedMethod] = function (key, ...args) {
          if (key === 'music_volume') throw new DOMException('Volume unavailable', 'SecurityError')
          return original.call(this, key, ...args)
        }
      }
      window.sampleCount = window.contextCount = 0
      const sample = AnalyserNode.prototype.getByteFrequencyData
      AnalyserNode.prototype.getByteFrequencyData = function (data) {
        window.sampleCount++
        return sample.call(this, data)
      }
      window.AudioContext = class extends AudioContext {
        constructor(...args) {
          super(...args)
          window.contextCount++
        }
      }
    },
    { theme, volume, blockedMethod },
  )
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    requests.push(path)
    if (url.origin !== new URL(base).origin) return route.abort()
    if (path === '/community/articles.json') return route.fulfill({ json: [] })
    if (mock[path]) return route.fulfill({ json: mock[path] })
    if (path === '/api/music/lyrics/sample.wav') {
      if (url.searchParams.get('v') !== song.lyricsVersion) issues.push('missing lyric revision')
      return route.fulfill({ contentType: 'text/plain; charset=utf-8', body:
        '[tonks-srt:1]\n[00:02]等晚风吹过堤岸\n[00:04]我把星光藏进了口袋\n[00:08]\n[00:11]想在下一站和你分享\n[00:11]At the next station\n[00:16]晚安\n[00:18]\n[00:32]明天见\n[00:35]' })
    }
    if (path === '/api/music/lyrics/cover.wav') {
      if (url.searchParams.has('v')) issues.push('original revision leaked into uploaded take')
      return route.fulfill({ contentType: 'text/plain; charset=utf-8', body:
        '[tonks-duet-v1:dGVzdA==]\n[00:04]海上有星星\n[00:11]灯光闪烁\n[00:16]夜色正好' })
    }
    if (path.startsWith('/api/'))
      return route.fulfill({ json: { code: 0, comments: [], data: [], count: 0, items: [] } })
    if (path.startsWith('/music/cover/'))
      return route.fulfill({
        contentType: 'image/jpeg',
        body: await (await page.request.get(base + '/assets/avatar.jpg')).body(),
      })
    if (path.endsWith('.wav')) {
      if (failOnce && path === '/music/sample.wav') {
        failOnce = false
        return route.fulfill({ status: 404 })
      }
      const start = Number((route.request().headers().range || '').match(/bytes=(\d+)/)?.[1] || 0)
      return route.fulfill({
        status: 206,
        body: wav.subarray(start),
        contentType: 'audio/wav',
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Range': 'bytes ' + start + '-' + (wav.length - 1) + '/' + wav.length,
        },
      })
    }
    return route.continue()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  try {
    await page.goto(deepLink ? base + '/?open=community' : base, { waitUntil: 'domcontentloaded' })
    if (deepLink) {
      const composer = page.locator('#community-composer')
      await composer.waitFor({ timeout: 25000 })
      assert.ok(!new URL(page.url()).searchParams.has('open'))
      await page.keyboard.press('Escape')
      await composer.waitFor({ state: 'detached' })
    }
    await button('播放').waitFor({ timeout: 25000 })
    await page.waitForTimeout(800)
    assert.ok(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.querySelectorAll('audio').length === 1,
      ),
    )
    assert.equal(await page.locator('audio').evaluate((el) => el.volume), expectedVolume)
    const duration = page.locator('.scrubber span').last()
    assert.equal(await duration.textContent(), '0:55')
    assert.equal(await page.locator('.scrubber input').isDisabled(), true)
    assert.equal(await page.evaluate(() => navigator.mediaSession?.metadata ?? null), null)
    if (width > 960) {
      const bulletin = await page.locator('.bulletin').boundingBox()
      const deck = await page.locator('.deck').boundingBox()
      assert.ok(bulletin.x + bulletin.width <= deck.x && deck.x + deck.width <= width)
    }
    assert.equal(await page.locator('.state strong').textContent(), 'VSCode 编辑器')
    assert.equal(await page.getByText('打开终端', { exact: true }).count(), 0)
    assert.ok(!requests.some(s => s === '/music/sample.wav' || s.startsWith('/api/music/lyrics/') || s.includes('MobileLyrics')))
    assert.ok(
      await page.evaluate(
        () =>
          document.querySelector('.links').getBoundingClientRect().bottom <=
          document.querySelector('.app-footer').getBoundingClientRect().top,
      ),
    )
    await button('播放列表').click()
    const playlist = page.locator('.playlist')
    await playlist.waitFor()
    await page.waitForTimeout(260)
    const rows = await playlist.locator('li').evaluateAll(items => items.map(item => {
      const title = item.querySelector('b').getBoundingClientRect()
      const singers = item.querySelector('.singers')?.getBoundingClientRect()
      return {
        height: item.offsetHeight, overflow: item.scrollWidth - item.clientWidth,
        aligned: !singers || (singers.left >= title.right && singers.top < title.bottom && singers.bottom > title.top),
      }
    }))
    assert.equal(rows.length, 2)
    assert.equal(rows[0].height, rows[1].height)
    assert.ok(rows.every(row => row.aligned && row.overflow <= 1))
    assert.deepEqual(await playlist.locator('.singers button span').allTextContents(), ['郭采洁', '七草日花'])
    await button('播放模式 列表循环').click()
    await button('播放模式 随机播放').click()
    await button('播放模式 单曲循环').waitFor()
    await page.keyboard.press('Escape')
    await playlist.waitFor({ state: 'detached' })
    await button('播放模式 单曲循环').click()
    await button('播放模式 列表循环').waitFor()
    // A cover also ends in .wav because its path contains the song filename.
    assert.deepEqual(requests.filter(path => music.some(track => path === '/music/' + track.filename)), [])
    if (interact) {
      await button('项目').click()
      assert.ok((await page.locator('.headline').getAttribute('href')).endsWith('/projects/'))
      await button('时光机').click()
      assert.ok((await page.locator('.headline').getAttribute('href')).endsWith('/timeline/'))
      await button('取消静音').click()
      assert.equal(await page.locator('audio').evaluate((el) => el.volume), 0.7)
      await button('播放').click()
      await page.waitForFunction(() => document.querySelector('audio').error)
      await button('播放').click()
      await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.1)
      assert.equal(await duration.textContent(), '0:50')
      assert.equal(await page.evaluate(() => navigator.mediaSession.metadata.artist), song.artist)
      // Media keys and lock-screen interruptions do not call store.togglePlay().
      await page.evaluate(() => document.querySelector('audio').pause())
      await button('播放').waitFor()
      await page.evaluate(() => document.querySelector('audio').play())
      await button('暂停').waitFor()
      await button('播放模式 列表循环').click()
      await button('播放模式 随机播放').click()
      await page.evaluate(() => { document.querySelector('audio').currentTime = 49.9 })
      await page.waitForFunction(() => {
        const el = document.querySelector('audio')
        return !el.paused && el.src.endsWith('sample.wav') && el.currentTime < 3
      })
      await button('播放模式 单曲循环').click()
      const current = page.locator('.verse.current span')
      await page.locator('.scrubber input').fill('5')
      await page.locator('.verse.current span', { hasText: '我把星光藏进了口袋' }).waitFor()
      await button('暂停').click()
      const cues = requests.filter(s => s.endsWith('/lyrics/sample.wav')).length
      await page.waitForTimeout(400)
      assert.equal(await current.textContent(), '我把星光藏进了口袋')
      // A rest holds the previous row. Its next neighbor must slide into place
      // at the next actual cue, even when playback crosses the gap naturally.
      const seek = page.locator('.scrubber input')
      await seek.fill('9')
      assert.equal(await current.textContent(), '我把星光藏进了口袋')
      const previousVerse = await current.elementHandle()
      await seek.fill('10.5')
      await button('播放').click()
      await page.locator('.verse.current small').waitFor()
      assert.equal(await page.locator('.verse.current small').textContent(), 'At the next station')
      assert.equal(await previousVerse.evaluate(el => el.parentElement?.classList.contains('neighbor')), true)
      await button('暂停').click()
      await seek.fill('30')
      await page.locator('.verse.current span', { hasText: '晚安' }).waitFor()
      await seek.fill('47')
      await page.locator('.verse.current span', { hasText: '明天见' }).waitFor()
      await seek.fill('0')
      await page.locator('.verse.current span', { hasText: '等晚风吹过堤岸' }).waitFor()
      assert.equal(await previousVerse.evaluate(el => el.isConnected), false)
      await previousVerse.dispose()
      await seek.fill('12')
      await page.locator('.verse.current small').waitFor()
      await button('播放').click()
      assert.equal(requests.filter(s => s.endsWith('/lyrics/sample.wav')).length, cues)
      await button('播放列表').click()
      assert.equal(await page.locator('.playlist .track-time').first().textContent(), '0:50')
      assert.equal(await page.locator('.playlist .track-time').last().textContent(), '--:--')
      await page.evaluate(() => document.querySelector('audio').pause())
      await page.waitForFunction(() => document.querySelector('.deck .play').ariaLabel === '播放')
      await page.getByRole('button', { name: /切换到七草日花/ }).click()
      await page.locator('.verse.current span', { hasText: '灯光闪烁' }).waitFor()
      assert.equal(await page.evaluate(() => document.querySelector('audio').paused), true)
      await page.evaluate(() => document.querySelector('audio').play())
      await page.waitForFunction(() => {
        const el = document.querySelector('audio')
        return el.src.endsWith('cover.wav') && !el.paused && el.currentTime >= 11 && el.readyState >= 2
      })
      assert.equal(await page.evaluate(() => navigator.mediaSession.metadata.artist), version.artist + ' · AI')
      await page.locator('.verse.current span', { hasText: '灯光闪烁' }).waitFor()
      assert.equal(await page.locator('.verse.current').count(), 1)
      assert.ok(!requests.some(s => s.endsWith('/lyrics/other.wav')))
      assert.equal(await duration.textContent(), '0:50')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(350)
      await button('打开日记').click()
      await page
        .getByText(/圣诞快乐/)
        .first()
        .waitFor()
      await page.keyboard.press('Escape')
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        window.firstAudio = document.querySelector('audio')
      })
      for (const landscape of [
        { width: 844, height: 390 },
        { width: 1024, height: 430 },
      ]) {
        await page.setViewportSize(landscape)
        await page.waitForTimeout(350)
        assert.ok(await page.locator('.mobile-home .deck').isVisible())
      }
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(350)
      assert.ok(
        await page.evaluate(
          () =>
            window.firstAudio === document.querySelector('audio') &&
            !window.firstAudio.paused &&
            window.firstAudio.currentTime >= 12,
        ),
      )
      await button('下一首').click()
      await page.waitForFunction(() => document.querySelector('audio').src.endsWith('other.wav'))
      await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.1)
      await page.locator('.floating-lyrics').waitFor({ state: 'detached' })
      assert.ok(!requests.some(s => s.endsWith('/lyrics/other.wav')))
      assert.ok(await page.evaluate(() => !window.contextCount))
      // Keep an unsent comment and the same audio when switching layouts.
      await button('评论').click()
      const composer = page.locator('#community-composer')
      const draft = '尚未发送的评论草稿'
      await composer.fill(draft)
      assert.deepEqual(
        requests.filter(p => forbidden.test(p) &&
          p !== '/api/music/lyrics/sample.wav' && p !== '/api/music/lyrics/cover.wav'),
        [],
      )
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.waitForFunction(() => window.sampleCount > 1)
      assert.equal(await composer.inputValue(), draft)
      await page.setViewportSize({ width, height })
      await page.waitForSelector('.mobile-home')
      assert.equal(await composer.inputValue(), draft)
      await page.keyboard.press('Escape')
      await composer.waitFor({ state: 'detached' })
      await button('暂停').waitFor()
      assert.ok(
        await page.evaluate(
          () => document.querySelector('audio') === window.firstAudio && !window.firstAudio.paused,
        ),
      )
      await button('暂停').click()
      await page.locator('.theme-toggle').click()
      await page.waitForSelector('.mobile-home.night')
    }
    if (!interact) {
      assert.equal(await page.evaluate(() => window.contextCount), 0)
      assert.deepEqual(
        requests.filter((p) => forbidden.test(p)),
        [],
      )
    }
    console.log(width, height, theme, 'OK')
  } catch (e) {
    console.error(
      width,
      theme,
      e.message.slice(0, 450),
      (await page.locator('body').innerText()).slice(0, 380),
    )
    issues.push(e.message)
  } finally {
    await page.close()
  }
}
try {
  await Promise.all([
    check(390, 844, 'light', { interact: true, blockedMethod: 'setItem' }),
    check(393, 852, 'dark', { deepLink: true, blockedMethod: 'getItem', expectedVolume: 0.7 }),
    check(320, 568, 'light', { volume: 'NaN', expectedVolume: 0.7 }),
    check(844, 390, 'dark', { volume: '0.35' }),
    check(970, 420, 'dark', { volume: '4', expectedVolume: 0.7 }),
    check(1024, 430, 'light'),
  ])
  assert.equal(issues.length, 0)
} finally {
  await browser.close()
}
