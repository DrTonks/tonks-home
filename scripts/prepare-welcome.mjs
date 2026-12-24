// Optional, only needed when updating the welcome costume. No dependency on a running preview server.
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = process.argv[2]
if (!source) throw new Error('Usage: node scripts/prepare-welcome.mjs <Spine 3.6.53 outfit directory>')
const dest = fileURLToPath(new URL('../public/assets/welcome/', import.meta.url))
const model = JSON.parse(await readFile(join(source, 'data.json'), 'utf8'))
const texture = await readFile(join(source, 'data.png'))
if (model.skeleton.spine !== '3.6.53' || texture.toString('ascii', 8, 12) !== 'WEBP')
  throw new Error('Expected Spine 3.6.53 and a WebP texture stored as data.png')

// Include transitions referenced by the motion events, even if no line calls them directly.
const required = new Set(['wait', 'surp1', 'smile3', 'think1', 'smile1'])
for (const mood of ['wait', 'smile', 'surp']) {
  required.add('lip_' + mood)
  required.add('lip_' + mood + '_s')
}
for (const name of required) {
  const motion = model.animations[name]
  if (!motion) throw new Error('Missing welcome animation: ' + name)
  for (const event of motion.events ?? []) {
    if (event.name === 'relay' && event.string) required.add(event.string)
  }
}
model.animations = Object.fromEntries([...required].map(name => [name, model.animations[name]]))
await mkdir(dest, { recursive: true })
await Promise.all([
  writeFile(join(dest, 'stand.json'), JSON.stringify(model)),
  writeFile(join(dest, 'sheet.webp'), texture),
  copyFile(join(source, 'data.atlas'), join(dest, 'stand.atlas')),
  copyFile(join(source, 'preview.png'), join(dest, 'preview.png')),
])
console.log('Prepared welcome costume with', required.size, 'motions')
