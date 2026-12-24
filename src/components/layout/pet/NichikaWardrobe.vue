<script setup lang="ts">
import { type ObjectDirective, computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Clock3, Check, Download, X, Shirt, Loader2, HardDriveDownload } from 'lucide-vue-next'
import { available, catalog, wear, type Outfit } from './outfits'
import type { ActorLook } from '../welcome/actor'

const props = defineProps<{
  dock?: HTMLElement
  current: string
  automatic: boolean
  apply: (look: ActorLook, id: string) => void
}>()
const emit = defineEmits<{ pin: [id: string]; close: []; mirror: [node: HTMLElement] }>()
const dialog = ref<HTMLDialogElement>()
const mirror = ref<HTMLElement>()
const looks = ref<Outfit[]>([])
const saved = ref(new Set<string>())
const filter = ref('all')
const filters = [['all', '全部'], ['daily', '日常'], ['stage', '舞台'], ['local', '已下载']] as const
const rack = ref<HTMLElement>()
const pending = ref('')
const percent = ref(0)
const message = ref('')
const worn = computed(() => looks.value.find(item => item.id === props.current) ?? looks.value[0])
const group = computed(() => looks.value.filter(item => filter.value === 'all' ||
  (filter.value === 'local' ? saved.value.has(item.url) : item.category === filter.value)))
const ready = (item: Outfit) => !item.url || saved.value.has(item.url)
let request: AbortController | undefined
let disposed = false

// Native lazy-loading may preload the entire scroll area. Limit speculation
// to the visible rows and one extra row in this rack.
let thumbnails: IntersectionObserver | undefined
const vThumb: ObjectDirective<HTMLImageElement, string> = {
  mounted(el, binding) {
    if (!thumbnails) el.src = binding.value
    else {
      el.dataset.thumb = binding.value
      thumbnails.observe(el)
    }
  },
  unmounted(el) { thumbnails?.unobserve(el) },
}

function select(value: string) {
  filter.value = value
  if (rack.value) rack.value.scrollTop = 0
}

async function choose(item: Outfit) {
  if (closing || disposed) return
  request?.abort()
  request = undefined
  pending.value = message.value = ''
  if (item === worn.value) {
    emit('pin', item.id)
    return
  }
  const job = request = new AbortController()
  pending.value = item.id
  percent.value = 0
  const timer = setTimeout(() => job.abort(), 30000)
  try {
    const cached = await wear(item, job.signal, value => { percent.value = value },
      look => props.apply(look, item.id))
    if (cached && item.url) saved.value.add(item.url)
    if (request !== job) return
    if (!cached) message.value = '已换上，浏览器未能保存这套服装。'
  } catch {
    if (request !== job) return
    saved.value.delete(item.url)
    message.value = job.signal.aborted ? '下载超时，请重试。' : '这套没能换上，点击服装重试。'
  } finally {
    clearTimeout(timer)
    if (request === job) {
      pending.value = ''
      request = undefined
    }
  }
}
// The same portrait is teleported into the top layer. Only its transform
// animates; the WebGL canvas never gets copied or recreated.
let flight: Animation | undefined
let closing = false
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
function settle() {
  flight?.finish()
}
function travel(back: boolean) {
  const figure = mirror.value?.firstElementChild as HTMLElement | null
  const home = props.dock?.getBoundingClientRect()
  if (!figure || !home?.height || !figure.animate || document.hidden || reduced.matches) return
  // If dismissed mid-flight, depart from the current visual position.
  const from = back ? figure.getBoundingClientRect() : home
  flight?.cancel()
  const studio = figure.getBoundingClientRect()
  if (!studio.height) return
  const map = (rect: DOMRect) => {
    const dx = rect.left + rect.width / 2 - studio.left - studio.width / 2
    return 'translate(' + dx + 'px,' + (rect.top - studio.top) + 'px) scale(' + rect.height / studio.height + ')'
  }
  const animation = flight = figure.animate([
    { transform: map(from) }, { transform: map(back ? home : studio) },
  ], {
    duration: back ? 410 : 540,
    easing: back ? 'cubic-bezier(.38,0,.16,1)' : 'cubic-bezier(.22,.75,.15,1)',
    fill: 'both',
  })
  return animation.finished.catch(() => {}).then(() => {
    if (flight !== animation || disposed || back) return
    animation.cancel()
    flight = undefined
  })
}
// Back/OS close requests can be non-cancelable. Immediately hand the canvas
// back to its desktop slot if the browser already removed the top layer.
function onNativeClose() {
  if (!disposed) emit('close')
}
async function close() {
  if (closing || disposed) return
  closing = true
  const job = request
  request = undefined
  job?.abort()
  dialog.value?.classList.remove('ready')
  dialog.value?.querySelector('.fitting')?.setAttribute('inert', '')
  const returning = travel(true)
  if (returning) await returning
  if (disposed) return
  dialog.value?.close()
  emit('close')
}
onMounted(async () => {
  dialog.value!.showModal()
  dialog.value!.focus({ preventScroll: true })
  emit('mirror', mirror.value!)
  await nextTick()
  if (disposed || closing) return
  window.addEventListener('resize', settle)
  document.addEventListener('visibilitychange', settle)
  reduced.addEventListener('change', settle)
  void travel(false)
  dialog.value!.classList.add('ready')
  if (typeof IntersectionObserver !== 'undefined') {
    thumbnails = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target as HTMLImageElement
        el.src = el.dataset.thumb!
        thumbnails?.unobserve(el)
      }
    }, { root: rack.value, rootMargin: '100px 0px' })
  }
  try {
    const list = await catalog()
    const found = await available(list)
    if (disposed || closing) return
    saved.value = found
    looks.value = list
  } catch {
    message.value = '衣橱暂时打不开，请稍后重试。'
  }
})
onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('resize', settle)
  document.removeEventListener('visibilitychange', settle)
  reduced.removeEventListener('change', settle)
  flight?.cancel()
  thumbnails?.disconnect()
  request?.abort()
  request = undefined
  dialog.value?.close()
})
</script>

<template>
  <dialog class="closet" ref="dialog" aria-labelledby="closet-title" @cancel.prevent="close"
    @keydown.esc.prevent.stop="close" @close="onNativeClose" @click.self="close" @contextmenu.prevent>
    <div class="frame">
      <section class="fitting">
        <div class="collection">
          <header>
            <div class="label"><Shirt :size="20" /> NICHIKA <span>/</span> WARDROBE</div>
            <h2 id="closet-title">日花的衣橱 <small v-if="looks.length">{{ group.length }} 套</small></h2>
            <div class="filters" role="group" aria-label="服装分类">
              <button v-for="[id, label] in filters" :key="id" type="button"
                :aria-pressed="filter === id" @click="select(id)">{{ label }}</button>
            </div>
          </header>
          <div class="rack" ref="rack">
            <button v-for="item in group" :key="item.id" type="button" class="look"
              :aria-pressed="item === worn" :aria-busy="pending === item.id"
              :aria-label="item.name + (item === worn ? '，穿着中' : ready(item) ? '，换上' : '，下载并换上')"
              :title="item.name + (ready(item) ? '' : ' · ' + Math.ceil(item.bytes/1024) + ' KiB')"
              @click="choose(item)">
              <span class="photo"><img v-thumb="item.thumb" decoding="async" width="110" height="220" alt="" draggable="false"></span>
              <span class="badge" v-if="item === worn"><Check :size="14" :stroke-width="3" /></span>
              <span class="badge" v-else-if="item.id === pending"><Loader2 class="loading" :size="14" /></span>
              <span class="badge" v-else-if="!ready(item)"><Download :size="14" /></span>
              <span class="name">{{ item.name }}</span>
              <span v-if="pending === item.id" class="progress" role="progressbar" aria-label="下载进度"
                :aria-valuenow="percent"><i :style="{width: percent + '%'}" /></span>
            </button>
            <p v-if="looks.length && !group.length" class="empty">还没有下载服装</p>
          </div>
          <footer aria-live="polite">
            <button type="button" class="clock" :aria-pressed="automatic" :disabled="!!pending || !worn"
              title="只使用已下载的服装，点选款式可固定穿着"
              @click="emit('pin', automatic ? worn!.id : '')">
              <Clock3 :size="15" /> 随时间换装
            </button>
            <HardDriveDownload :size="15" />
            <span v-if="pending">正在换装 · {{ percent }}%</span>
            <span v-else>{{ message || (automatic ? '关上衣橱后，只自动换上已下载的款式' : '已固定穿着，服装保存在此浏览器') }}</span>
          </footer>
        </div>
        <div class="studio">
          <div class="caption" aria-live="polite" v-if="worn">
            <span>{{ worn.category === 'daily' ? 'DAILY' : 'STAGE' }} &nbsp; / &nbsp; {{ String(looks.indexOf(worn) + 1).padStart(2, '0') }}</span>
            <strong>{{ worn.name }}</strong>
          </div>
          <button type="button" class="close" aria-label="关闭衣橱" @click="close"><X :size="19" /></button>
        </div>
      </section>
      <div class="mirror" ref="mirror" aria-hidden="true" />
    </div>
  </dialog>
</template>

<style scoped>
.closet {
  --panel: #fcfaf7;
  --ink: #302c39;
  --sub: #6f6774;
  --line: #e3dde3;
  --accent: #825070;
  --soft: #f5e6eb;
  --photo: #f1edef;
  --wall: #d7c5c7;
  --light: #fffaf1;
  position: fixed;
  inset: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  width: 100%;
  height: 100dvh;
  max-width: none;
  max-height: none;
  overflow: hidden;
  user-select: none;
  outline: none;
}
.dark .closet {
  --panel: #211f29;
  --ink: #f9f1ed;
  --sub: #c7bdca;
  --line: #423b4c;
  --accent: #f1b8c8;
  --soft: #4a3444;
  --photo: #322e3a;
  --wall: #383040;
  --light: #8b707f;
}
.closet[open] { display: grid; place-items: center; }
.closet::backdrop {
  background: #10132180;
  backdrop-filter: blur(9px);
  opacity: 0;
  transition: opacity .3s;
}
.closet.ready::backdrop { opacity: 1; }
.frame { position: relative; width: min(960px, 92vw); height: min(660px, 87dvh); }
.fitting {
  display: grid; height: 100%; grid-template-columns: 54% 46%;
  border: 1px solid var(--line);
  border-radius: 23px;
  overflow: hidden;
  background: var(--panel);
  box-shadow: 0 20px 68px #130b2338;
  opacity: 0;
  transition: opacity .24s ease-out;
  pointer-events: none;
}
.ready .fitting { opacity: 1; transition: opacity .34s .075s ease-out; pointer-events: auto; }
.collection { min-height: 0; min-width: 0; display: flex; flex-direction: column; }
header { padding: 26px 26px 0; }
.label, .caption span { color: var(--accent); font: 600 10px/1.4 ui-monospace, monospace; letter-spacing: .18em; }
.label { display:flex; gap: 9px; align-items: center; }
.label span { opacity: .5; }
h2 { margin: 7px 0 14px; font-size: 27px; line-height: 1.35; font-weight: 700; }
h2 small { margin-left: 5px; color: var(--sub); font-size: 13px; font-weight: 500; }
.filters { display:flex; gap: 5px; padding-bottom: 14px; }
.filters button { padding: 6px clamp(9px, 1.1vw, 18px); border-radius: 99px; color: var(--sub); font-weight: 500; font-size: 14px; }
.filters button[aria-pressed="true"] { color: var(--panel); background: var(--ink); }
.filters button[aria-pressed="false"]:hover, .close:hover { background: var(--soft); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.rack {
  --shot: clamp(92px, 13dvh, 118px);
  grid-auto-rows: calc(var(--shot) + 34px);
  min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  display: grid; flex: 1; align-content: start; padding: 5px 14px 12px 26px;
  grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px 9px;
  scrollbar-width: thin; scrollbar-color: var(--line) transparent; margin-right: 7px;
}
.look {
  position: relative; border-radius: 12px; border: 1px solid var(--line);
  overflow: hidden; background: var(--photo); transition: border-color .15s;
}
.look[aria-pressed="true"], .look:hover { border-color: var(--accent); }
.look[aria-pressed="true"] { box-shadow: 0 0 0 1px var(--accent); color: var(--accent); }
.photo { display: block; overflow:hidden; height: var(--shot); }
.photo img { margin: 0 auto; width: 100%; height: auto; max-width: 118px; transform-origin: 50% 15%; transition: transform .23s; }
.look:hover img { transform: scale(1.045); }
.name { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; padding: 6px 3px; font-size: 13px; background: var(--panel); }
.badge, .close {
  position: absolute; right: 5px; top: 5px; display: grid; place-items: center;
  width: 24px; height: 24px; border-radius: 50%; background: var(--panel); color: var(--ink);
}
.look[aria-pressed="true"] .badge { background: var(--accent); color: var(--panel); }
.progress { position: absolute; inset: auto 0 0; height: 4px; background: var(--line); }
.progress i { display: block; background: var(--accent); height: 100%; }
.loading { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg) } }
.empty { grid-column: 1/-1; text-align:center; padding-top: 3em; color: var(--sub); }
footer { display: flex; gap: 9px; align-items: center; padding: 14px 26px; border-top: 1px solid var(--line); font-size: 12px; color: var(--sub); }
.clock {
  display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; margin-right: 4px;
  border-radius: 99px; border: 1px solid var(--line); padding: 5px 10px;
}
.clock[aria-pressed="true"] { border-color: var(--accent); background: var(--soft); color: var(--accent); }
.clock[aria-pressed="true"]::after { content: '✓'; }
.clock:disabled { opacity: .55; }
.studio {
  overflow: hidden; position: relative;
  background: radial-gradient(ellipse at 44% 66%,var(--light),transparent 74%),
    repeating-linear-gradient(99deg,#fff1 0,transparent 12%,#50324308 17%),
    var(--wall);
}
.studio::before { content:''; position:absolute; inset: 7% 8% -10%; border-radius: 50% 50% 0 0/35% 35% 0 0; border: 1px solid #fff6; box-shadow: 0 0 60px #fff2; }
.mirror { position: absolute; inset: 12% 0 1px 54%; pointer-events: none; }
.close { right: 18px; top: 18px; width: 36px; height: 36px; }
.caption { position:absolute; top: 23px; left: 24px; max-width: calc(100% - 85px); color: #362133; }
.dark .caption { color: #fff7f8; }
.caption span { color: inherit; }
.caption strong { display:block; font-size: 20px; font-weight: 600; }
@media (max-width: 940px) { .rack { grid-template-columns: repeat(3,minmax(0,1fr)); } }
@media (max-height: 580px) {
  header { padding-top: 10px; }
  .label { display:none; }
  h2 { font-size: 20px; margin: 0 0 6px; }
  .filters { padding-bottom: 6px; }
  footer { padding-block: 7px; }
  .caption { top: 12px; left: 16px; }
  .caption strong { font-size: 15px; }
  .mirror { top: 17%; }
}
@media (prefers-reduced-motion:reduce) { .closet::backdrop, .closet .fitting, .loading, .photo img { animation:none; transition:none; } }
</style>
