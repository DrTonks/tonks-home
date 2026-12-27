// Run against a local pnpm dev server. Audio, cover uploads and API calls stay offline.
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
const bundled = JSON.parse(
  await readFile(new URL('../src/lib/performance-catalogue.json', import.meta.url)),
)
const originalArt = await readFile(new URL('../public/assets/avatar.jpg', import.meta.url))
const newArt = await readFile(new URL('../public/emojis/v1/laopu/think.jpg', import.meta.url))

// Serve 30 seconds of silent mono PCM even when a bundled track is selected.
const wav = Buffer.alloc(44 + 8000 * 30, 128)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(8000, 24)
wav.writeUInt32LE(8000, 28)
wav.writeUInt16LE(1, 32)
wav.writeUInt16LE(8, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)

async function check(admin, savedVersions = {}) {
  const eclipse = {
    filename: 'ECLIPSE_4a41e344.mp3',
    title: 'Eclipse',
    artist: 'Aimer',
    hasCover: true,
    coverVersion: 3,
    performanceCoverVersions: { ...savedVersions },
  }
  const xiaoban = {
    filename: 'xiaoban_de7cfddb.mp3',
    title: '小半',
    artist: '陈粒',
    hasCover: true,
  }
  const duet = {
    filename: 'duet.mp3',
    title: '世界上的另一个我',
    artist: '阿肆, 郭采洁',
    hasCover: true,
    coverVersion: 5,
  }
  const alternate = {
    ...duet,
    filename: 'other.mp3',
    artist: '七草日花, 阿肆',
    versionOf: duet.filename,
    isAiCover: true,
    coverVersion: 7,
  }
  const fresh = { filename: 'new.mp3', title: '自定义新歌', artist: '甲', hasCover: true }
  const blank = {
    filename: 'blank.mp3',
    title: fresh.title,
    artist: '乙',
    versionOf: fresh.filename,
  }
  const eclipseTake = bundled[eclipse.filename][0]
  const xiaobanTake = bundled[xiaoban.filename][0]
  assert.equal(eclipseTake.id, xiaobanTake.id)
  const bundledTarget = { groupFilename: eclipse.filename, performanceId: eclipseTake.id }
  const bundledUrl =
    '/music/cover/' +
    encodeURIComponent(eclipse.filename) +
    '?performanceId=' +
    encodeURIComponent(eclipseTake.id) +
    '&v=12'
  const archive = Array.from({ length: 14 }, (_, i) => ({
    filename: 'archive-' + i + '.mp3',
    title: '存档 ' + i,
    artist: '试音',
  }))
  const music = [eclipse, xiaoban, duet, alternate, fresh, blank, ...archive]
  const uploads = []
  let rejectNextFileUpload = true
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: admin ? 'dark' : 'light',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(12000)
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (url.origin !== origin) return route.abort()
    if (path === '/api/music/list') return route.fulfill({ json: { success: true, music } })
    if (path === '/api/music/upload') {
      const form = await new Response(request.postDataBuffer(), {
        headers: request.headers(),
      }).formData()
      if (!admin || !form.get('file')?.size || form.has('versionOf') || form.has('cover'))
        return route.fulfill({ status: 400 })
      const file = { filename: 'latest.wav', title: form.get('title'), artist: form.get('artist') }
      music.unshift(file)
      return route.fulfill({ json: { success: true, file } })
    }
    if (path === '/api/music/cover/upload') {
      const form = await new Response(request.postDataBuffer(), {
        headers: request.headers(),
      }).formData()
      if (!admin || request.method() !== 'POST' || !form.get('cover')?.size)
        return route.fulfill({ status: 400 })
      if (form.has('groupFilename') || form.has('performanceId')) {
        const groupFilename = form.get('groupFilename')
        const performanceId = form.get('performanceId')
        if (
          form.has('filename') ||
          groupFilename !== eclipse.filename ||
          performanceId !== eclipseTake.id
        )
          return route.fulfill({ status: 400 })
        uploads.push({ groupFilename, performanceId })
        eclipse.performanceCoverVersions[performanceId] = 12
        return route.fulfill({
          json: { success: true, groupFilename, performanceId, coverVersion: 12 },
        })
      }
      const file = music.find((song) => song.filename === form.get('filename'))
      if (!file) return route.fulfill({ status: 400 })
      if (rejectNextFileUpload) {
        rejectNextFileUpload = false
        return route.fulfill({ status: 200, json: { success: false } })
      }
      uploads.push({ filename: file.filename })
      file.hasCover = true
      file.coverVersion = (file.coverVersion ?? 0) + 1
      return route.fulfill({ json: { success: true } })
    }
    if (path.startsWith('/music/cover/')) {
      if (url.searchParams.has('performanceId')) {
        if (
          path + url.search !== bundledUrl ||
          eclipse.performanceCoverVersions[eclipseTake.id] !== 12
        )
          return route.fulfill({ status: 404 })
        return route.fulfill({ contentType: 'image/jpeg', body: newArt })
      }
      const filename = decodeURIComponent(path.slice('/music/cover/'.length))
      const updated = uploads.some((upload) => upload.filename === filename)
      return route.fulfill({ contentType: 'image/jpeg', body: updated ? newArt : originalArt })
    }
    if (path.endsWith('.mp3')) return route.fulfill({ contentType: 'audio/wav', body: wav })
    if (/^\/(api|community|music|images)\//.test(path) || request.method() !== 'GET')
      return route.fulfill({ json: { code: 0, data: [], music: [], items: [] } })
    return route.continue()
  })
  await page.addInitScript(
    ({ version, admin }) => {
      localStorage.setItem('welcome_shown_version', version)
      localStorage.setItem('home_expanded', '1')
      localStorage.setItem('pet_active_type', 'static')
      localStorage.setItem('music_volume', '0')
      if (admin) localStorage.setItem('admin_secret', 'local-test-only')
    },
    { version, admin },
  )
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '打开曲库' }).click({ timeout: 25000 })
  const tracks = page.locator('.tracks li')
  await tracks.first().waitFor()
  assert.equal(await tracks.count(), 4 + archive.length)
  const row = (song) => tracks.filter({ has: page.getByText(song.title, { exact: true }) })
  const editor = (song) => row(song).getByRole('button', { name: /封面/ })
  const disc = page.locator('.record-room .record-window:not(.exchanging) .vinyl-label')

  function coverUrl(song, take) {
    if (take === eclipseTake && song.performanceCoverVersions[take.id]) return bundledUrl
    return (
      take.coverUrl ??
      (take.hasCover ? '/music/cover/' + take.filename + '?v=' + (take.coverVersion ?? 0) : '')
    )
  }
  async function verify(song, take) {
    const url = coverUrl(song, take)
    const current = row(song)
    await page.locator('.record-room .screen').getByText(take.artist, { exact: false }).waitFor()
    assert.equal(await editor(song).count(), Number(admin), song.title + ' · ' + take.artist)
    if (admin) await editor(song).click({ trial: true })
    if (url) {
      await current.locator('img').evaluate((img) => img.decode())
      assert.equal(await current.locator('img').getAttribute('src'), url)
      await disc.locator('img.loaded').waitFor()
      assert.equal(await disc.locator('img').getAttribute('src'), url)
    } else {
      await disc.locator('.default-label').waitFor()
      assert.equal(await current.locator('img').count(), 0)
      assert.equal(await disc.locator('img').count(), 0)
    }
  }
  async function select(song, take) {
    const toggle = row(song).locator('.singers button').filter({ hasText: take.artist })
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
    await verify(song, take)
  }
  async function chooseFile(button, name = 'local.jpg', buffer = newArt, mimeType = 'image/jpeg') {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()])
    await chooser.setFiles({ name, mimeType, buffer })
  }
  async function upload(song, take, playing = song, selected = take) {
    const refreshed = page.waitForResponse(origin + '/api/music/list')
    await chooseFile(editor(song))
    await refreshed
    assert.deepEqual(
      uploads.at(-1),
      take === eclipseTake ? bundledTarget : { filename: take.filename },
    )
    await row(song)
      .locator('img[src="' + coverUrl(song, take) + '"]')
      .waitFor()
    await verify(playing, selected)
  }

  await verify(eclipse, eclipse)
  // Both bundled takes share an artist ID and a default image. Only Eclipse is overridden.
  await select(xiaoban, xiaobanTake)
  await select(eclipse, eclipseTake)
  if (admin) await upload(eclipse, eclipseTake)
  assert.equal(await row(eclipse).locator('img').getAttribute('src'), bundledUrl)
  assert.equal(await row(xiaoban).locator('img').getAttribute('src'), xiaobanTake.coverUrl)
  await select(eclipse, eclipse)
  assert.equal(
    await row(eclipse).locator('img').getAttribute('src'),
    '/music/cover/ECLIPSE_4a41e344.mp3?v=3',
  )
  await select(xiaoban, xiaobanTake)
  await select(xiaoban, xiaoban)
  await select(duet, alternate)
  if (admin) {
    // Replacing another row's cover must not change the current recording, even on retry.
    const alert = page.locator('.library > [role="alert"]')
    const original = await row(eclipse).locator('img').getAttribute('src')
    const stream = await page.locator('audio').getAttribute('src')
    await chooseFile(editor(eclipse))
    await alert.waitFor()
    assert.match(await alert.innerText(), /封面上传失败/)
    assert.equal(await row(eclipse).locator('img').getAttribute('src'), original)
    assert.equal(await page.locator('audio').getAttribute('src'), stream)
    await verify(duet, alternate)
    await upload(eclipse, eclipse, duet, alternate)
    assert.equal(await alert.count(), 0)
    assert.equal(await page.locator('audio').getAttribute('src'), stream)
    await upload(duet, alternate)
  }
  await select(duet, duet)
  if (admin) await upload(duet, duet)
  await select(duet, alternate)
  await select(fresh, blank)
  if (admin) await upload(fresh, blank)
  await select(fresh, fresh)
  await select(eclipse, eclipseTake)
  const fileTargets = [eclipse, alternate, duet, blank].map(({ filename }) => ({ filename }))
  assert.deepEqual(uploads, admin ? [bundledTarget, ...fileTargets] : [])
  if (admin) {
    // The new first song must be visible after a filtered, scrolled upload.
    const search = page.getByRole('searchbox', { name: '搜索歌曲、歌手' })
    const list = page.locator('.record-room .tracks')
    await search.fill('存档')
    assert.ok(
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight
        return el.scrollTop > 0
      }),
    )
    await page.getByRole('button', { name: '上传歌曲' }).click()
    const dialog = page.getByRole('dialog', { name: '上传音乐' })
    const submit = dialog.getByRole('button', { name: '上传', exact: true })
    await chooseFile(dialog.getByText('点击选择文件'), '置顶测试.wav', wav, 'audio/wav')
    await dialog.locator('#upload-artist').fill('测试歌手')
    // Rejecting an oversized replacement must drop the previously selected file.
    await chooseFile(dialog.getByText('选择 JPG / PNG / WebP 图片'))
    await chooseFile(dialog.getByText('local.jpg'), 'large.jpg', Buffer.alloc(5 * 1024 * 1024 + 1))
    assert.ok(await submit.isDisabled())
    await dialog.getByRole('button', { name: '不传封面' }).click()
    const audio = page.locator('audio')
    const before = await audio.evaluate((el) => ({ url: el.src, time: el.currentTime }))
    assert.ok(before.time > 0)
    await submit.click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await search.inputValue(), '')
    assert.equal(await list.evaluate((el) => el.scrollTop), 0)
    assert.equal(await tracks.first().locator('span').first().innerText(), '01')
    await tracks.first().getByText('置顶测试', { exact: true }).waitFor()
    assert.ok(
      await audio.evaluate(
        (el, previous) => el.src === previous.url && !el.paused && el.currentTime >= previous.time,
        before,
      ),
    )
    await verify(eclipse, eclipseTake)
  }
  await page.close()
  console.log(admin ? 'Admin library covers passed' : 'Visitor library covers passed')
  return eclipse.performanceCoverVersions
}

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--mute-audio'] })
try {
  const savedVersions = await check(true)
  await check(false, savedVersions)
} finally {
  await browser.close()
}
