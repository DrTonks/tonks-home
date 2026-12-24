// Run locally after changing a take: FFMPEG=/path/to/ffmpeg node scripts/prepare-welcome-voice.mjs
// Originals stay in ignored .tmp/. Publish only the processed MP3 and its mouth track.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const originals = process.env.WELCOME_TAKES_DIR || fileURLToPath(new URL('../.tmp/welcome-voice/', import.meta.url))
const output = fileURLToPath(new URL('../src/assets/welcome-voice/', import.meta.url))
const cues = JSON.parse(await readFile(join(output, 'cues.json'), 'utf8'))
const clips = process.argv.length > 2 ? process.argv.slice(2) : cues
for (const name of clips) {
  if (!cues.includes(name)) throw new Error('Unknown welcome recording: ' + name)
}
const ffmpeg = (args, input) => execFileSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', ...args],
  { input, maxBuffer: 16 * 1024 * 1024, windowsHide: true })
const pcm = (path, rate) => ffmpeg(['-i', path, '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'])

// Use the decoded delivery file (including the real silent lead-in) as the 24 Hz lip clock.
function mouthTrack(data) {
  const levels = []
  const samples = data.length / 2
  for (let i = 0; i < samples; i += 1000) {
    const end = Math.min(i + 1000, samples)
    let energy = 0
    for (let j = i; j < end; j++) energy += data.readInt16LE(j * 2) ** 2
    levels.push(10 * Math.log10(Math.max(1, energy / (end - i))))
  }
  const target = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * .92)]
  const env = levels.map(v => Math.min(1, Math.max(0, (v - target + 25) / 26)))
  return Buffer.from(env.map((v, i) =>
    Math.round(255 * (.16 * (env[i-1] ?? 0) + .68 * v + .16 * (env[i+1] ?? 0)))))
}

// 350 ms of PCM lets the output device wake up *while* media time advances.
// Delaying play() alone would leave a sleeping device asleep.
const lead = Buffer.alloc(44100 * 2 * 350 / 1000)
for (const name of clips) {
  // Prefer lossless takes; keep the original MP3 workflow for existing lines.
  const wav = join(originals, name + '.wav')
  const source = pcm(existsSync(wav) ? wav : join(originals, name + '.mp3'), 44100)
  const dest = join(output, name + '.mp3')
  ffmpeg(['-y', '-f', 's16le', '-ar', '44100', '-ac', '1', '-i', 'pipe:0',
    '-c:a', 'libmp3lame', '-b:a', '96k', dest], Buffer.concat([lead, source]))
  const data = pcm(dest, 24000)
  const track = mouthTrack(data)
  let first = 0
  while (first < data.length / 2 && Math.abs(data.readInt16LE(2 * first)) < 200) first++
  if (first < 24 * 320 || first === data.length / 2 || Math.abs(data.length / 48000 - source.length / 88200 - .35) > .08)
    throw new Error('Check start or duration: ' + name)
  await writeFile(join(output, name + '.bin'), track)
  console.log(name, 'first signal', Math.round(first / 24), 'ms, mouth frames', track.length)
}
