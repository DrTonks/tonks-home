<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { Bold, BookOpen, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Pencil, Smile, Strikethrough } from 'lucide-vue-next'
import DiaryDateIndex from './DiaryDateIndex.vue'
import CommunityEmojiPicker from '@/components/blog/CommunityEmojiPicker.vue'
import CommunityEmojiText from '@/components/blog/CommunityEmojiText.vue'
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { readDiary, readDiaryPage, saveDiary, type DiaryPage } from '@/api/diary'
import { useAdminStore } from '@/stores/admin'

const props = defineProps<{ initialDay?: string; active: boolean }>()
const admin = useAdminStore()
const dates = ref<string[]>([])
const today = ref('')
const entry = ref<DiaryPage | null>(null)
const draft = ref<DiaryPage | null>(null)
const originalText = ref('')
const textarea = ref<HTMLTextAreaElement>()
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const retryDay = ref('')
const conflict = ref(false)
const latestText = ref<string | null>(null)
const direction = ref('older')
const indexOpen = ref(false)
const indexTrigger = ref<HTMLButtonElement>()
const emojiOpen = ref(false)
const preview = ref(false)
const insertError = ref('')
const dayLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', timeZone: 'UTC' })
const index = computed(() => dates.value.indexOf(entry.value?.day ?? ''))
const older = computed(() => dates.value[index.value + 1])
const newer = computed(() => dates.value[index.value - 1])
const locked = computed(() => loading.value || !!draft.value)
const reading = computed(() => props.active && !locked.value && !indexOpen.value && !error.value ? entry.value : null)
const controller = new AbortController()
let startTouch: Touch | undefined

function focusHeading(event: Event) {
  const dialog = event.currentTarget
  if (!(dialog instanceof HTMLElement)) return
  const title = dialog.querySelector<HTMLElement>('[data-diary-title]')
  if (!title) return
  event.preventDefault()
  title.focus({ preventScroll: true })
}

function canClose() {
  return !saving.value && (!draft.value || draft.value.content === originalText.value ||
    window.confirm('放弃尚未保存的日记修改？'))
}
defineExpose({ canClose, reading })

async function load(day = '') {
  loading.value = true
  error.value = ''
  retryDay.value = day
  try {
    if (day) {
      const next = await readDiaryPage(day, controller.signal)
      direction.value = day < (entry.value?.day ?? day) ? 'older' : 'newer'
      entry.value = next
    } else {
      const book = await readDiary(controller.signal)
      dates.value = book.dates
      today.value = book.today
      entry.value = book.entry
      if (props.initialDay && book.dates.includes(props.initialDay) && props.initialDay !== book.entry?.day) {
        retryDay.value = props.initialDay
        entry.value = await readDiaryPage(props.initialDay, controller.signal)
      }
    }
  } catch {
    if (!controller.signal.aborted) error.value = '日记暂时无法读取。'
  } finally { loading.value = false }
}
function turn(day?: string) {
  if (!day || locked.value) return
  if (indexOpen.value) closeIndex()
  if (day !== entry.value?.day) void load(day)
}
function closeIndex() {
  indexOpen.value = false
  indexTrigger.value?.focus({ preventScroll: true })
}
function toggleIndex() {
  if (!locked.value) indexOpen.value = !indexOpen.value
}
function closeEmojis() {
  emojiOpen.value = false
  textarea.value?.focus({ preventScroll: true })
}
function onEscape(event: KeyboardEvent) {
  if (indexOpen.value || emojiOpen.value) {
    event.preventDefault()
    if (indexOpen.value) closeIndex()
    else closeEmojis()
  }
}
async function insertText(value: string, wrap = false) {
  const input = textarea.value
  const page = draft.value
  if (!input || !page || saving.value) return
  const start = input.selectionStart
  const end = input.selectionEnd
  const selected = page.content.slice(start, end)
  const inserted = wrap ? value + selected + value : value
  if (page.content.length - selected.length + inserted.length > input.maxLength) {
    insertError.value = '剩余字数不足。'
    return
  }
  insertError.value = ''
  page.content = page.content.slice(0, start) + inserted + page.content.slice(end)
  emojiOpen.value = false
  await nextTick()
  input.focus({ preventScroll: true })
  const caret = start + value.length
  input.setSelectionRange(caret, wrap ? caret + selected.length : caret)
}
function onArrow(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || locked.value || indexOpen.value ||
      (event.target as HTMLElement).closest('textarea, input')) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    turn(event.key === 'ArrowLeft' ? older.value : newer.value)
  }
}
function onTouchEnd(event: TouchEvent) {
  const end = event.changedTouches[0]
  if (startTouch && end && end.identifier === startTouch.identifier) {
    const dx = end.clientX - startTouch.clientX
    if (Math.abs(dx) > 55 && Math.abs(dx) > 1.5 * Math.abs(end.clientY - startTouch.clientY))
      turn(dx > 0 ? older.value : newer.value)
  }
  startTouch = undefined
}
async function edit(page: DiaryPage) {
  if (!admin.isLoggedIn || locked.value) return
  indexOpen.value = false
  conflict.value = false
  latestText.value = null
  draft.value = { ...page }
  originalText.value = page.content
  error.value = ''
  await nextTick()
  textarea.value?.focus()
}
function cancelEdit() {
  if (canClose()) { draft.value = null; error.value = '' }
}
async function compareLatest() {
  if (!draft.value || saving.value) return
  saving.value = true
  try {
    const latest = await readDiaryPage(draft.value.day, controller.signal)
    draft.value.revision = latest.revision
    latestText.value = latest.content
    originalText.value = latest.content
    conflict.value = false
    error.value = ''
  } catch { error.value = '最新版本读取失败，请重试。' }
  finally { saving.value = false }
}
async function save() {
  if (!draft.value || !admin.isLoggedIn || saving.value || !draft.value.content.trim()) return
  saving.value = true
  error.value = ''
  try {
    const page = await saveDiary(draft.value, admin.secret)
    if (!dates.value.includes(page.day)) dates.value = [page.day, ...dates.value].sort().reverse()
    entry.value = page
    draft.value = null
  } catch (cause) {
    conflict.value = isAxiosError(cause) && cause.response?.status === 409
    error.value = isAxiosError(cause) && typeof cause.response?.data?.message === 'string'
      ? cause.response.data.message : '保存失败，文字仍在，可以重试。'
  } finally { saving.value = false }
}
watch(draft, () => { emojiOpen.value = false; preview.value = false; insertError.value = '' })
watch(() => admin.isLoggedIn, active => { if (!active) draft.value = null })
onMounted(() => load())
onBeforeUnmount(() => controller.abort())
</script>

<template>
  <DialogContent data-pet-panel="diary" class="diary-book" data-community-overlay-root @open-auto-focus="focusHeading" @keydown="onArrow" @escape-key-down="onEscape">
    <div class="diary-heading">
      <BookOpen :size="18" aria-hidden="true" />
      <DialogTitle data-diary-title tabindex="-1">日记</DialogTitle>
    </div>
    <DialogDescription class="sr-only">按日期阅读日记，可用左右方向键翻页。</DialogDescription>
    <div v-if="draft" class="diary-editor">
      <label for="diary-body">{{ draft.day }} · 写日记</label>
      <details v-if="latestText !== null" open class="diary-comparison"><summary>已保存的最新内容</summary><p>{{ latestText }}</p></details>
      <div v-if="preview" class="diary-preview" aria-label="日记预览">
        <CommunityEmojiText class="diary-text" :text="draft.content" :compact="false" inline-only />
      </div>
      <textarea v-show="!preview" id="diary-body" ref="textarea" v-model="draft.content" maxlength="2000" :disabled="saving" @input="insertError = ''" />
      <div class="diary-format" role="group" aria-label="日记格式">
        <button type="button" title="加粗" aria-label="加粗" :disabled="saving || preview" @click="insertText('**', true)"><Bold :size="16" /></button>
        <button type="button" title="删除线" aria-label="删除线" :disabled="saving || preview" @click="insertText('~~', true)"><Strikethrough :size="17" /></button>
        <button type="button" title="选择表情" aria-label="选择表情" :aria-expanded="emojiOpen" :disabled="saving || preview"
          @click="emojiOpen = !emojiOpen"><Smile :size="17" /></button>
        <button class="diary-preview-toggle" type="button" :disabled="saving || !draft.content" :aria-pressed="preview"
          @click="preview = !preview; emojiOpen = false">{{ preview ? '继续编辑' : '预览' }}</button>
      </div>
      <CommunityEmojiPicker v-if="emojiOpen && !saving" :anchor="null" embedded @select="insertText" @close="closeEmojis" />
      <p v-if="insertError" class="diary-error" role="status">{{ insertError }}</p>
      <div class="diary-tools">
        <small>{{ draft.content.length }} / 2000</small>
        <button type="button" :disabled="saving" @click="cancelEdit">取消</button>
        <button class="diary-save" type="button" :disabled="saving || conflict || !draft.content.trim()" @click="save">
          {{ saving ? '保存中…' : '保存日记' }}
        </button>
      </div>
    </div>
    <template v-else>
      <DiaryDateIndex v-if="indexOpen" id="diary-index" :dates="dates" :current="entry?.day" @choose="turn" />
      <div v-show="!indexOpen" class="diary-leaves" :aria-busy="loading"
        @touchstart.passive="startTouch = $event.touches.length === 1 ? $event.touches[0] : undefined"
        @touchcancel="startTouch = undefined" @touchend.passive="onTouchEnd">
        <Transition :name="'turn-' + direction">
          <article v-if="entry" :key="entry.day" class="diary-leaf">
            <time :datetime="entry.day">{{ entry.day }}</time>
            <CommunityEmojiText class="diary-text" :text="entry.content" :compact="false" inline-only />
          </article>
        </Transition>
        <p v-if="!entry && error" class="diary-empty diary-error" role="alert">{{ error }}
          <button type="button" @click="load()">重试</button>
        </p>
        <p v-else-if="!entry" class="diary-empty">{{ loading ? '正在翻开日记…' : '还没有写下日记。' }}</p>
      </div>
      <!-- Keep the real footer rows in layout while loading so centering stays stable. -->
      <nav class="diary-nav" :class="{ invisible: !dates.length }" :inert="!dates.length" aria-label="日记翻页">
        <button type="button" aria-label="上一篇日记" :aria-disabled="locked || !older" :tabindex="older ? 0 : -1" @click="turn(older)">
          <ChevronLeft :size="18" />
        </button>
        <button ref="indexTrigger" type="button" class="diary-date-trigger" aria-label="按日期跳转"
          :aria-expanded="indexOpen" :aria-controls="indexOpen ? 'diary-index' : undefined" :aria-disabled="locked" @click="toggleIndex">
          <CalendarDays :size="15" aria-hidden="true" />
          <span>{{ entry ? dayLabel.format(new Date(entry.day)) : '日期目录' }}</span>
          <ChevronDown :size="13" aria-hidden="true" />
        </button>
        <button type="button" aria-label="下一篇日记" :aria-disabled="locked || !newer" :tabindex="newer ? 0 : -1" @click="turn(newer)">
          <ChevronRight :size="18" />
        </button>
      </nav>
      <div v-if="admin.isLoggedIn" class="diary-tools" :class="{ invisible: !today }" :inert="!today">
        <button v-if="entry" type="button" :disabled="locked" @click="edit(entry)"><Pencil :size="13" />编辑本页</button>
        <button v-if="!dates.includes(today)" type="button" :disabled="locked || !today"
          @click="edit({day: today, content: '', revision: 0})">写今天的日记</button>
      </div>
    </template>
    <p v-if="error && (entry || draft)" class="diary-error" role="alert">{{ error }}
      <button v-if="!draft" type="button" @click="load(retryDay)">重试</button>
      <button v-else-if="conflict" type="button" :disabled="saving" @click="compareLatest">对照最新内容</button>
    </p>
  </DialogContent>
</template>

<style>
.diary-book {
  --paper: #faf6ed;
  --ink: #44392f;
  --pencil: #77624f;
  --rule: #ded4c6;
  --diary-line: 1.625rem;
  width: min(30rem, calc(100vw - 2rem));
  max-height: calc(100dvh - 2rem);
  overflow: auto;
  gap: .75rem;
  padding: 1rem 1.25rem 1rem 2.65rem;
  border: 1px solid var(--rule);
  border-radius: .45rem .95rem .95rem .45rem;
  background: linear-gradient(90deg, #0002, transparent .8rem) left / 1.3rem 100% no-repeat, var(--paper);
  color: var(--ink);
}
@media (prefers-reduced-motion: no-preference) {
  .diary-book[data-state="open"] { animation: diary-arrive 320ms cubic-bezier(.22,.76,.32,1) both; }
  .diary-book[data-state="closed"] { animation: diary-leave 180ms ease-in both; }
}
@media (prefers-reduced-motion: reduce) {
  .diary-book[data-state] { animation: none; }
}
@keyframes diary-arrive {
  from { opacity: 0; transform: translate(-50%, calc(-50% + 18px)) scale(.96); }
  to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
}
@keyframes diary-leave {
  to { opacity: 0; transform: translate(-50%, calc(-50% + 10px)) scale(.98); }
}
html.dark .diary-book { --paper: #292722; --ink: #efe7db; --pencil: #ccbaa3; --rule: #49443c; }
.diary-book::before {
  content: ''; position: absolute; top: .85rem; bottom: .85rem; left: .53rem; width: .65rem;
  background: radial-gradient(circle, var(--pencil) 2px, transparent 3px) center top / 100% var(--diary-line) repeat-y;
  opacity: .55; pointer-events: none;
}
.diary-heading, .diary-tools, .diary-nav, .diary-tools button { display: flex; align-items: center; gap: .5rem; }
.diary-heading { padding-right: 2.5rem; padding-bottom: .65rem; border-bottom: 1px dashed var(--rule); }
.diary-heading svg, .diary-leaf time, .diary-editor label { color: var(--pencil); }
.diary-heading h2:focus { outline: none; }
.diary-heading h2 { font-family: inherit; font-size: 1.05rem; letter-spacing: .09em; }
.diary-leaves { position: relative; isolation: isolate; perspective: 700px; overflow: hidden; touch-action: pan-y; }
.diary-leaves, .diary-index, .diary-preview, .diary-editor textarea { height: clamp(7.5rem, 24dvh, 12.5rem); }
.diary-leaf, .diary-preview, .diary-editor textarea {
  background-color: var(--paper);
  background-image: repeating-linear-gradient(to bottom,
    transparent 0 calc(var(--diary-line) - 1px), var(--rule) 0 var(--diary-line));
  background-attachment: local;
}
.diary-leaf { height: 100%; overflow: auto; padding: 0 .45rem; }
.diary-leaf time, .diary-editor label { font-size: .78rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.diary-leaf time { display: block; line-height: var(--diary-line); }
.diary-book .diary-text, .diary-editor textarea { line-height: var(--diary-line); white-space: pre-wrap; overflow-wrap: anywhere; }
.diary-empty { padding: 1.7rem 0; color: var(--pencil); }
.diary-nav { justify-content: space-between; border-top: 1px dashed var(--rule); padding-top: .4rem; }
.diary-book button { border-radius: .3rem; }
.diary-nav button, .diary-tools button, .diary-error button { min-height: 2rem; padding: .2rem .45rem; }
.diary-date-trigger { display: inline-flex; align-items: center; gap: .5rem; color: var(--pencil); font-size: .84rem; font-weight: 600; }
.diary-date-trigger[aria-expanded="true"] { background: color-mix(in srgb, var(--pencil) 12%, var(--paper)); }
.diary-date-trigger[aria-expanded="true"] svg:last-child { transform: rotate(180deg); }
.diary-book .diary-text .community-inline-emoji { width: 1.55em !important; height: 1.55em !important; margin: 0 .06em; vertical-align: -.4em; }
.diary-book .diary-text code { font-size: 1em; }
.diary-preview { margin: .5rem 0; padding: 0 .4rem; overflow: auto; }
.diary-format { display: flex; gap: .2rem; border-top: 1px dashed var(--rule); padding-top: .3rem; margin-bottom: .4rem; }
.diary-format button { display: grid; place-items: center; width: 2rem; height: 2rem; color: var(--pencil); }
.diary-format .diary-preview-toggle { margin-left: auto; width: auto; padding: .2rem .45rem; font-size: .8rem; }
.diary-format button[aria-expanded="true"] { background: var(--rule); }
.diary-editor > .emoji-embedded { margin-bottom: .55rem; }
.diary-book :is(button:disabled, [aria-disabled="true"]) { opacity: .34; cursor: default; }
.diary-book button:enabled:not([aria-disabled="true"]):hover { background: var(--rule); }
.diary-book :is(button, textarea):focus-visible { outline: 2px solid var(--pencil); outline-offset: 1px; }
.diary-tools { justify-content: flex-end; font-size: .8rem; }
.diary-tools small { margin-right: auto; color: var(--pencil); }
.diary-editor textarea { display: block; width: 100%; margin: .5rem 0; padding: 0 .4rem; color: inherit; resize: none; }
.diary-save { font-weight: 700; }
.diary-comparison { max-height: 6rem; overflow: auto; font-size: .85rem; }
.diary-comparison p { white-space: pre-wrap; overflow-wrap: anywhere; }
.diary-error { font-size: .85rem; color: var(--pencil); }
.diary-error button { text-decoration: underline; }
.turn-older-enter-active, .turn-newer-enter-active, .turn-older-leave-active, .turn-newer-leave-active {
  transition: transform 280ms ease, opacity 230ms ease; backface-visibility: hidden;
}
.turn-older-leave-active, .turn-newer-leave-active { position: absolute; inset: 0; pointer-events: none; }
.turn-older-enter-from, .turn-newer-leave-to { transform: rotateY(-35deg) translateX(-12%); transform-origin: left; opacity: 0; }
.turn-newer-enter-from, .turn-older-leave-to { transform: rotateY(35deg) translateX(12%); transform-origin: right; opacity: 0; }
@media (prefers-reduced-motion: reduce) { .diary-leaves article { transition: none; } }
</style>
