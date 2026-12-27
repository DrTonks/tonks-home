// node scripts/prepare-nichika-motions.mjs ../blogExample/nichika
// Each costume has its own sleeve timelines. Never mix data between skeletons.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
const out = new URL('../src/assets/nichika-motions/',import.meta.url)
const catalog = JSON.parse(await readFile(new URL('../src/data/nichika-outfits.json',import.meta.url)))
// Stay on the resident's optional pack. The welcome and mobile entry points
// do not need these facial timelines or any additional texture.
const names = [
  'wait1 wait2 wait3 wait4 touch shy1 think2 smile2 surp2 anger1 sad1 yes no eye_left eye_right eye_front',
  'face_wait face_smile1 face_smile2 face_close2 face_close3',
  'face_anger1 face_anger2 face_rebellion1 face_rebellion2 face_sad face_shy face_serious face_surp face_excite',
  'lip_anger lip_anger_s lip_sad lip_sad_s lip_shy lip_rebellion',
].join(' ').split(' ')
await mkdir(out,{ recursive:true })
const seen = new Map()
for (const {id} of catalog) {
  const file = join(process.argv[2], 'spine/idols', ...id.split('-'), 'data.json')
  const {skeleton,animations} = JSON.parse(await readFile(file))
  const key = skeleton.hash.replace(/[^a-zA-Z0-9]/g,'_')
  const pack = {}
  for (const name of names) {
    if (!animations[name]) throw Error(id+' missing '+name)
    pack[name] = animations[name]
    for (const event of pack[name].events ?? [])
      if (event.name === 'relay') {
        if (!animations[event.string]) throw Error('Unknown relay in '+id)
        // prepare-outfits already includes the relays for the five base poses.
        const bundled = ['wait','smile1','smile3','think1','surp1'].some(pose =>
          animations[pose].events?.some(e => e.name === 'relay' && e.string === event.string))
        if (!bundled) pack[event.string] = animations[event.string]
      }
  }
  const bytes = gzipSync(JSON.stringify(pack),{level:9})
  if (seen.has(key) && !bytes.equals(seen.get(key))) throw Error('Hash collision '+id)
  seen.set(key,bytes)
  await writeFile(new URL(key+'.bin',out),bytes)
}
console.log(seen.size,'motion packs',Math.max(...[...seen.values()].map(x=>x.length)),'max bytes')
