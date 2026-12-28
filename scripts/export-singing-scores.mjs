import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createServer } from 'vite'

// Offline export for inspection. Run from tonks-home with a private directory
// containing library.json and each recording's <filename>.lrc and .bin files.
if (!process.argv[2]) throw Error('Pass a local library snapshot directory')
const source = resolve(process.argv[2])
const output = join(source, 'scores')
const items = JSON.parse((await readFile(join(source,'library.json'), 'utf8')).replace(/^\uFEFF/, ''))
const server = await createServer({
  configFile: false, server: { middlewareMode: true, watch: null, hmr: false },
  resolve: { alias: { '@': resolve('src') } }, optimizeDeps: { noDiscovery: true }, appType: 'custom',
})
try {
  const load = path => server.ssrLoadModule('/src/' + path + '.ts')
  const { parseDuetLrc } = await load('lib/duet')
  const { parseLRC } = await load('lib/lrc')
  const { withVocalises, singingLines } = await load('components/layout/pet/singingCues')
  const { readArticulation } = await load('components/layout/pet/articulation')
  const { singingScore } = await load('components/layout/pet/singingScore')
  await mkdir(output, { recursive: true })
  const index = []
  for (const { filename, title, artist, hasLyrics, hasLipSync, lipSyncVersion, lyricsVersion } of items) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) throw Error('Unsafe filename')
    const meta = { title, artist, filename, lipSyncVersion, lyricsVersion }
    if (!hasLyrics || !hasLipSync) {
      index.push({ ...meta, skipped: hasLyrics ? 'no envelope' : 'no lyrics' })
      continue
    }
    const raw = await readFile(join(source, filename + '.lrc'), 'utf8')
    const part = parseDuetLrc(raw)?.nichika
    if (!part && raw.includes('[tonks-duet-')) throw Error('Invalid duet ' + filename)
    const frames = part?.mouth ?? new Uint8Array(await readFile(join(source, filename + '.bin')))
    const lines = part?.lines ?? withVocalises(singingLines(parseLRC(raw), lipSyncVersion), lipSyncVersion)
    const rows = singingScore(lines, frames)
    const detail = part ? undefined : readArticulation(raw, lines)
    const timeline = rows.map(({time, end, cues}) => {
      const precise = detail?.lines.get(time)
      return { time, end, cues: precise?.cues ?? cues, accentsMs: precise?.accents }
    })
    const file = filename + '.json'
    const total = timeline.reduce((n, r) => n + r.cues.length, 0)
    for (const { time, end, cues } of timeline) {
      let last = time
      for (const cue of cues) {
        if (!(cue.from >= last && cue.until > cue.from && cue.until <= end)) throw Error('Invalid timing ' + filename)
        last = cue.until
      }
    }
    await writeFile(join(output, file), JSON.stringify({ ...meta, timeline, breathsMs: detail?.breaths }, null, 2))
    index.push({ ...meta, file, part: part ? 'nichika' : 'lead', lines: rows.length, cues: total })
    console.log(title, artist, rows.length, total)
  }
  await writeFile(join(output, 'index.json'), JSON.stringify(index, null, 2))
} finally {
  await server.close()
}
