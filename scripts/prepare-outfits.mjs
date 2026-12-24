// Optional offline preparation only. Requires sharp 0.34.x, not needed for dev/build.
// node scripts/prepare-outfits.mjs <nichika directory> [absolute path to node_modules/sharp]
// Add a source ID and display name below, then regenerate and commit the catalog and files together.
// IDs are deliberately explicit: this script does not publish unrelated or duplicate outfits.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const source = process.argv[2]
if (!source) throw new Error('Provide the directory containing spine/idols')
const sharp = createRequire(import.meta.url)(process.argv[3] || 'sharp')
const dest = fileURLToPath(new URL('../public/assets/nichika/', import.meta.url))
const catalog = new URL('../src/data/nichika-outfits.json', import.meta.url)
const welcome = new URL('../public/assets/welcome/', import.meta.url)
const defaultId = 'stand-1930240010'
const names = {
  'stand-1930240010': '夏日校服',
  'stand-3000240230': '唱片店店员',
  'stand_costume-1040240100': '月光圆舞曲',
  'stand-1040240060': '小小恐龙',
  'stand_costume-3000240040': '圣夜斗篷',
  'stand-1040240010': '紫藤贝雷帽',
  'stand_costume-3000240310': '星空色彩',
  'stand-3000240620': '猫耳少女',
  'stand_costume-1040240050': '花园草帽',
  'stand-3000240280': '格纹侦探',
  'stand_costume-1040240030': '暗夜蔷薇',
  'stand-3000240340': '玉兔祭典',
  'stand-1030240010': '橘子汽水',
  'stand-1030240020': '薄荷条纹',
  'stand-1040240020': '轻风假日',
  'stand-1040240030': '晴空夹克',
  'stand-1040240040': '午后茶会',
  'stand-1040240050': '焦糖开衫',
  'stand-1040240070': '雪白蕾丝',
  'stand-1040240080': '咖啡时光',
  'stand-1040240090': '白色发带',
  'stand-1040240100': '草莓格纹',
  'stand-1040240110': '抹茶针织',
  'stand-3000240020': '午夜魔女',
  'stand-3000240030': '水蓝运动服',
  'stand-3000240060': '深蓝训练服',
  'stand-3000240180': '薄荷花语',
  'stand-3000240250': '夏日喷泉',
  'stand-3000240260': '居家时光',
  'stand-3000240320': '海岛假日',
  'stand-3000240330': '蓝色制服',
  'stand-3000240360': '黑猫礼裙',
  'stand-3000240370': '红色学院',
  'stand-3000240420': '橘色夏天',
  'stand-3000240430': '机械白兔',
  'stand-3000240460': '灰色条纹',
  'stand-3000240470': '夏日重逢',
  'stand-3000240550': '纯白夏日',
  'stand-3000240560': '夏日微醺',
  'stand-3000240610': '夏日暖阳',
  'stand_costume-1030240010': '蓝金协奏',
  'stand_costume-1030240020': '橙色节拍',
  'stand_costume-1040240010': '薄荷黑兔',
  'stand_costume-1040240020': '霓虹夜色',
  'stand_costume-1040240040': '银灰月影',
  'stand_costume-1040240060': '复古军乐',
  'stand_costume-1040240070': '海风来信',
  'stand_costume-1040240080': '玩具剧场',
  'stand_costume-1040240090': '黑白条纹',
  'stand_costume-1040240110': '夜幕骑士',
  'stand_costume-1930240010': '白色羽翼',
  'stand_costume-3000240070': '黑白序曲',
  'stand_costume-3000240140': '落日航线',
  'stand_costume-3000240220': '星球连线',
  'stand_costume-3000240410': '白羽铃音',
  'stand_costume-3000240440': '彩羽华章',
  'stand_costume-3000240480': '黑糖蕾丝',
  'stand_costume-3000240530': '深海回响',
  'stand_costume-3000240540': '深海连帽',
  'stand_costume-3000240570': '海岛乐园',
}

const base = JSON.parse(await readFile(new URL('stand.json', welcome), 'utf8'))
const motions = Object.keys(base.animations)
const emitted = new Set()
const outfits = []
const clear = { r: 0, g: 0, b: 0, alpha: 0 }

async function asset(data, extension) {
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 20)
  const file = hash + extension
  if (emitted.has(file)) throw new Error('Duplicate asset ' + file)
  emitted.add(file)
  await writeFile(join(dest, file), data)
  return '/assets/nichika/' + file
}

async function texture(path) {
  // Source files are named data.png, but most later releases already contain WebP.
  const input = await readFile(path)
  const { format } = await sharp(input).metadata()
  if (format === 'webp') return input
  if (format !== 'png') throw new Error('Unsupported texture ' + path)
  const output = await sharp(input).webp({ lossless: true }).toBuffer()
  // Fully transparent texels may lose unused RGB values in WebP.
  const pixels = data => sharp(data).ensureAlpha().raw().toBuffer()
  const [a, b] = await Promise.all([pixels(input), pixels(output)])
  if (a.length !== b.length) throw new Error('Texture size mismatch ' + path)
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== b[i + 3] || (a[i + 3] && a.readUInt32LE(i) !== b.readUInt32LE(i)))
      throw new Error('Lossy texture conversion ' + path)
  }
  return output
}

async function pack(folder) {
  const model = JSON.parse(await readFile(join(folder, 'data.json'), 'utf8'))
  if (model.skeleton.spine !== base.skeleton.spine) throw new Error('Spine version mismatch ' + folder)
  const keep = new Set(motions)
  for (const name of keep) {
    const animation = model.animations[name]
    if (!animation) throw new Error('Missing ' + name + ' in ' + folder)
    for (const event of animation.events ?? []) {
      if (event.name === 'relay' && event.string) keep.add(event.string)
    }
  }
  model.animations = Object.fromEntries([...keep].map(name => [name, model.animations[name]]))
  const atlas = await readFile(join(folder, 'data.atlas'), 'utf8')
  const image = await texture(join(folder, 'data.png'))
  // Wire format: uint32 LE compressed length | gzip({ model, atlas }) | WebP.
  const data = gzipSync(JSON.stringify({ model, atlas }), { level: 9 })
  const header = Buffer.alloc(4)
  header.writeUInt32LE(data.length)
  return Buffer.concat([header, data, image])
}

await mkdir(dest, { recursive: true })
for (const [id, name] of Object.entries(names)) {
  const [group, code] = id.split('-')
  const folder = join(source, 'spine/idols', group, code)
  const category = group === 'stand' ? 'daily' : 'stage'
  // Keep the whole figure and align the head when the UI shows just the upper part.
  const preview = await sharp(join(folder, 'preview.png')).trim()
    .resize(110, 210, { fit: 'contain', position: 'north', background: clear })
    .extend({ top: 5, bottom: 5, background: clear }).webp({ quality: 78 }).toBuffer()
  const thumb = await asset(preview, '.webp')
  // Reuse the default outfit already shipped with the welcome dialog.
  const data = id === defaultId ? undefined : await pack(folder)
  const url = data ? await asset(data, '.bin') : ''
  outfits.push({ id, name, category, thumb, url, bytes: data?.length ?? 0 })
}
await writeFile(catalog, JSON.stringify(outfits, null, 2) + '\n')
for (const file of await readdir(dest)) {
  if (!emitted.has(file)) console.warn('No longer referenced, review before removing:', file)
}
console.log('Prepared', outfits.length, 'outfits and', emitted.size, 'assets')
