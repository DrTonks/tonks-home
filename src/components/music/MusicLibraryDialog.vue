<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, useId, watch, type Component, type ComponentPublicInstance } from 'vue'
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  ChevronDown,
  ChevronUp,
  Disc3,
  FileUp,
  ImagePlus,
  LoaderCircle,
  Trash2,
  Upload,
} from 'lucide-vue-next'
import { useMusicStore } from '@/stores/music'
import { useAdminStore } from '@/stores/admin'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import SingerSwitch from './SingerSwitch.vue'
import { isUploadedAiCover } from '@/lib/performances'
import MusicUploadDialog from './MusicUploadDialog.vue'
import type { MusicFile } from '@/api/music'
import { useSongDeletion } from './useSongDeletion'

defineProps<{ returning: boolean }>()
const open = defineModel<boolean>('open', { required: true })
const store = useMusicStore()
const emit = defineEmits<{ dock: [node: HTMLElement | null]; seek: [seconds: number] }>()
function attach(el: Element | ComponentPublicInstance | null) {
  emit('dock', el instanceof HTMLElement ? el : null)
}
const heading = ref<HTMLElement>()
function focusTitle(event: Event) {
  event.preventDefault()
  heading.value?.focus({ preventScroll: true })
}
const filter = ref('')
const list = ref<HTMLElement>()
async function showNewSong(filename: string) {
  // A stale list can follow a successful upload. Keep the current search in that case.
  if (!store.songs.some(song => song.filename === filename)) return
  filter.value = ''
  await nextTick()
  const index = tracks.value.findIndex(({ song }) => song.filename === filename)
  if (!list.value || index < 0) return
  if (index === 0) list.value.scrollTop = 0
  else list.value.querySelectorAll('li')[index]?.scrollIntoView({ block: 'nearest' })
}
const tracks = computed(() =>
  store.songs
    .map((song, idx) => ({ song, idx, cover: store.coverFor(song) }))
    .filter(({ song }) =>
      [
        song.title,
        song.artist,
        isUploadedAiCover(song) ? 'AI 翻唱' : '',
        ...store.performancesFor(song.filename).map(t => t.artist + (t.isAiCover ? ' AI 翻唱' : '')),
      ]
        .join(' ').toLowerCase().includes(filter.value.trim().toLowerCase()),
    ),
)
const time = (v: number) => Math.floor(v / 60) + ':' + String(Math.floor(v % 60)).padStart(2, '0')
watch(open, () => {
  filter.value = ''
})
const admin = useAdminStore()
const showUpload = ref(false)
const coverUploadingFor = ref<string | null>(null)
const error = ref('')
const calibration = shallowRef<Component>()
const calibrationButton = ref<HTMLButtonElement>()
const showCalibration = ref(false)
const loadingCalibration = ref(false)

watch([open, () => admin.secret], () => {
  showCalibration.value = false
  calibration.value = undefined
})

async function openCalibration() {
  if (loadingCalibration.value || !admin.isLoggedIn) return
  error.value = ''
  showCalibration.value = true
  loadingCalibration.value = true
  try {
    const dialog = await import('./MusicCalibrationDialog.vue')
    if (showCalibration.value) calibration.value = dialog.default
  } catch {
    if (showCalibration.value) error.value = '未能打开歌词校准，请刷新页面后重试。'
    showCalibration.value = false
  } finally {
    loadingCalibration.value = false
  }
}

function selectSong(filename: string) {
  const song = store.songs.find((item) => item.filename === filename)
  if (!song) return
  store.playSong(song)
  // Keep the deck open while listening or browsing.
}

function moveTrack(idx: number, dir: -1 | 1) {
  const to = idx + dir
  if (to < 0 || to >= store.songs.length) return
  const order = store.songs.map((song) => song.filename)
  ;[order[idx], order[to]] = [order[to], order[idx]]
  void store.reorder(order)
}

function pickCover(filename: string) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      error.value = '封面图片不能超过 5MB'
      return
    }
    coverUploadingFor.value = filename
    error.value = ''
    try {
      const result = await store.uploadCover(filename, file)
      if (!result.success) error.value = '封面上传失败，请稍后重试'
    } catch (cause) {
      console.warn('[music] cover upload failed', cause)
      error.value = '封面上传失败，请确认管理员登录状态后重试'
    } finally {
      coverUploadingFor.value = null
    }
  }
  input.click()
}

const {
  open: editOpen, busy, error: editError, title: editTitle, versions, choice, selected, multiple,
  replacing, audio, lyrics, fileError, canConfirm,
  request: requestEdit, cancel: cancelEdit, confirm: confirmEdit,
} = useSongDeletion()
const editHeading = ref<HTMLElement>()
const editNoticeId = useId()
let editTrigger: HTMLElement | null = null

function showEdit(song: MusicFile, event: MouseEvent, action: 'delete' | 'replace') {
  editTrigger = event.currentTarget as HTMLElement
  error.value = ''
  requestEdit(song, action)
}

function pickReplacement(event: Event, kind: 'audio' | 'lyrics') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Keep the selection in the dialog state so the same file can be reselected.
  input.value = ''
  if (!file || !editOpen.value || busy.value) return
  if (kind === 'audio') audio.value = file
  else lyrics.value = file
}

function restoreEditFocus(event: Event) {
  event.preventDefault()
  const target = editTrigger?.isConnected ? editTrigger : heading.value
  target?.focus({ preventScroll: true })
  editTrigger = null
}

// A pending upload may finish, but no file selection survives this dialog or login.
watch([open, () => admin.secret], () => { editOpen.value = false }, { flush: 'sync' })
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent :data-pet-panel="open && !returning ? 'records' : undefined" :class="returning || !open ? 'record-room returning' : 'record-room'" @open-auto-focus="focusTitle">
      <header ref="heading" tabindex="-1" class="record-head outline-none">
        <Disc3 :size="23" />
        <DialogTitle class="text-lg font-semibold tracking-wide">唱片曲库</DialogTitle>
        <DialogDescription class="sr-only">选歌、播放和管理曲库</DialogDescription>
      </header>
      <div class="library-body">
        <aside class="deck">
          <div class="hardware" />
          <div class="plinth">
            <div :ref="attach" class="spindle" />
          </div>
          <div class="screen">
            <div v-if="store.playbackNotice" role="status" class="text-xs">{{ store.playbackNotice }}</div>
            <div v-else class="truncate">
              {{ store.currentSong?.title || '等待选曲' }} ·
              {{ store.currentSong?.artist || 'Tonks' }}
            </div>
            <div class="flex items-center gap-3 mt-2">
              <time>{{ time(store.currentTime) }}</time>
              <input
                aria-label="播放进度"
                type="range"
                min="0"
                :max="store.duration || 1"
                step="0.1"
                :disabled="!store.duration"
                :value="store.currentTime"
                @input="emit('seek', Number(($event.target as HTMLInputElement).value))"
              />
              <time>{{ store.durationText() }}</time>
            </div>
          </div>
          <div class="keys">
            <button :disabled="store.isEmpty" @click="store.prev()" aria-label="上一首">
              <SkipBack :size="16" />
            </button>
            <button
              :disabled="store.isEmpty"
              @click="store.togglePlay()"
              :aria-label="store.isPlaying ? '暂停' : '播放'"
              class="play"
            >
              <component :is="store.isPlaying ? Pause : Play" :size="17" fill="currentColor" />
            </button>
            <button :disabled="store.isEmpty" @click="store.next()" aria-label="下一首">
              <SkipForward :size="16" />
            </button>
            <small>● {{ store.isPlaying ? 'PLAY' : 'STANDBY' }}</small>
          </div>
        </aside>
        <section class="library">
          <div class="index">
            <b>播放列表</b>
            <span class="text-xs">{{ tracks.length }} 首</span>
            <input
              v-model="filter"
              aria-label="搜索歌曲、歌手"
              placeholder="搜索歌曲、歌手"
              type="search"
            />
            <div v-if="admin.isLoggedIn" class="library-actions">
              <button
                ref="calibrationButton" type="button" aria-haspopup="dialog"
                :disabled="loadingCalibration" @click="openCalibration"
              >
                歌词校准
              </button>
              <Button size="sm" @click="showUpload = true">
                <Upload class="mr-2 h-4 w-4" />
                上传歌曲
              </Button>
            </div>
          </div>
          <p
            v-if="error"
            class="mb-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
            role="alert"
          >
            {{ error }}
          </p>
          <div ref="list" class="tracks">
            <div
              v-if="store.loading"
              class="grid place-items-center gap-2 py-12 text-muted-foreground"
              role="status"
            >
              <LoaderCircle class="h-6 w-6 animate-spin" aria-hidden="true" />
              <p class="text-sm">正在读取曲库…</p>
            </div>
            <div
              v-else-if="store.isEmpty"
              class="grid place-items-center gap-2 py-12 text-muted-foreground"
            >
              <Disc3 class="h-8 w-8 opacity-50" aria-hidden="true" />
              <p class="text-sm">曲库里还没有歌曲</p>
            </div>
            <p v-else-if="!tracks.length">没有匹配的歌曲</p>
            <ul v-else aria-label="歌曲列表">
              <li
                v-for="{ song, idx, cover: { url, filename } } in tracks"
                :key="song.filename"
                :class="{ chosen: song.filename === store.originalSong?.filename }"
              >
                <button
                  type="button"
                  class="track-start"
                  :aria-label="`播放《${song.title}》`"
                  @click="selectSong(song.filename)"
                />
                <span class="text-xs font-mono">{{ String(idx + 1).padStart(2, '0') }}</span>
                <button
                  v-if="admin.isLoggedIn"
                  type="button"
                  class="group relative grid h-12 w-12 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full border border-border bg-muted text-muted-foreground transition-colors hover:border-primary/60 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  :aria-label="url ? `替换《${song.title}》当前版本的封面` : `为《${song.title}》上传封面`"
                  :title="url ? '替换当前版本封面' : '上传封面'"
                  :disabled="!!coverUploadingFor"
                  @click.stop="pickCover(filename)"
                >
                  <img
                    loading="lazy"
                    v-if="url"
                    :src="url"
                    alt=""
                    class="h-full w-full object-cover transition-opacity group-hover:opacity-50 group-focus-visible:opacity-50"
                  />
                  <ImagePlus
                    v-if="coverUploadingFor !== filename"
                    class="absolute h-5 w-5"
                    :class="url && 'rounded bg-black/70 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100'"
                    aria-hidden="true"
                  />
                  <LoaderCircle
                    v-if="coverUploadingFor === filename"
                    class="absolute h-5 w-5 animate-spin text-primary"
                    aria-hidden="true"
                  />
                </button>
                <div
                  v-else
                  class="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-muted text-muted-foreground"
                  aria-hidden="true"
                >
                  <img
                    loading="lazy"
                    v-if="url"
                    :src="url"
                    alt=""
                    class="h-full w-full object-cover"
                  />
                  <Disc3 v-else class="h-5 w-5" />
                </div>

                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium text-foreground">{{ song.title }}</p>
                  <SingerSwitch v-if="store.performancesFor(song.filename).length" :song="song" />
                  <p v-else class="truncate text-xs text-muted-foreground">
                    {{ song.artist || 'Unknown' }}
                    <small
                      v-if="isUploadedAiCover(song)"
                      class="ml-1 inline-block rounded-[3px] border border-current px-0.5 align-middle font-sans text-[9px] font-semibold leading-[1.2]"
                      title="AI 翻唱"
                      aria-label="AI 翻唱"
                    >AI</small>
                  </p>
                </div>

                <span class="track-time">{{ store.durationText(song) }}</span>
                <div v-if="admin.isLoggedIn" class="flex shrink-0 flex-col">
                  <button
                    type="button"
                    class="rounded p-1 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                    :disabled="idx === 0"
                    :aria-label="`上移《${song.title}》`"
                    @click.stop="moveTrack(idx, -1)"
                  >
                    <ChevronUp class="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="rounded p-1 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                    :disabled="idx === store.songs.length - 1"
                    :aria-label="`下移《${song.title}》`"
                    @click.stop="moveTrack(idx, 1)"
                  >
                    <ChevronDown class="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div v-if="admin.isLoggedIn" class="flex shrink-0 flex-col">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    class="h-6 w-9 text-muted-foreground hover:text-primary"
                    :aria-label="`替换《${song.title}》的音频`"
                    title="替换音频"
                    aria-haspopup="dialog"
                    :disabled="busy || !!coverUploadingFor"
                    @click.stop="showEdit(song, $event, 'replace')"
                  >
                    <FileUp class="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    class="h-6 w-9 text-muted-foreground hover:text-destructive"
                    :aria-label="`删除《${song.title}》的版本`"
                    title="删除版本"
                    aria-haspopup="dialog"
                    :disabled="busy || !!coverUploadingFor"
                    @click.stop="showEdit(song, $event, 'delete')"
                  >
                    <Trash2 class="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </DialogContent>
  </Dialog>

  <Dialog v-if="admin.isLoggedIn && open" :open="editOpen" @update:open="cancelEdit">
    <DialogContent
      :role="replacing ? 'dialog' : 'alertdialog'"
      class="record-delete w-[calc(100vw-2rem)] max-w-sm max-h-[90dvh] overflow-y-auto rounded-xl p-5"
      :aria-busy="busy"
      @open-auto-focus.prevent="editHeading?.focus({ preventScroll: true })"
      @close-auto-focus="restoreEditFocus"
    >
      <div ref="editHeading" tabindex="-1" class="pr-9 outline-none">
        <DialogTitle class="leading-snug">
          {{ replacing ? '替换音频' : multiple ? '选择要删除的版本' : '删除歌曲' }}
        </DialogTitle>
        <DialogDescription class="mt-2 text-[color:var(--sub)]">
          《{{ editTitle }}》<template v-if="!multiple"> · {{ selected?.artist }}{{ selected?.ai ? '（AI 翻唱）' : '' }}</template>
        </DialogDescription>
      </div>
      <fieldset v-if="multiple" :aria-describedby="editNoticeId" :disabled="busy" class="grid min-w-0 gap-2">
        <legend class="sr-only">选择要{{ replacing ? '替换' : '删除' }}的歌手版本</legend>
        <label v-for="(version, index) in versions" :key="version.filename" class="version-choice">
          <input v-model="choice" name="music-version" type="radio" :value="version.filename" />
          <span class="min-w-0 flex-1">
            {{ version.artist }}
            <small v-if="version.ai" class="ai-mark">AI 翻唱</small>
            <small v-if="version.duplicate" class="block">{{ version.filename }}</small>
          </span>
          <small v-if="!index">主版本</small>
        </label>
      </fieldset>
      <fieldset v-if="replacing && selected" :key="choice" :disabled="busy" class="grid min-w-0 gap-2">
        <legend class="sr-only">选择替换文件</legend>
        <label class="version-choice">
          <input type="file" class="sr-only" aria-label="新音频" accept=".mp3,.wav,.ogg,.flac,.m4a,.aac" @change="pickReplacement($event, 'audio')" />
          <FileUp :size="16" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ audio?.name || '选择新音频' }}</span>
          <small>{{ audio ? '更换' : '必选' }}</small>
        </label>
        <label class="version-choice">
          <input type="file" class="sr-only" aria-label="新歌词" accept=".lrc,.srt" @change="pickReplacement($event, 'lyrics')" />
          <FileUp :size="16" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ lyrics?.name || '选择新歌词（LRC / SRT）' }}</span>
          <small>{{ lyrics ? '更换' : '可选' }}</small>
        </label>
        <button v-if="lyrics" type="button" class="justify-self-end text-xs text-[color:var(--accent)]" @click="lyrics = null">
          取消替换歌词
        </button>
      </fieldset>
      <div :id="editNoticeId" class="space-y-1 text-sm text-[color:var(--sub)]">
        <p v-if="replacing">
          <template v-if="multiple && !selected">请选择要替换的版本。</template>
          <template v-else>
            保留歌手、封面和排序，仅自动重算整曲口型。{{ lyrics ? '将一并替换歌词。' : '默认沿用原歌词，时间轴有变化时请上传新歌词。' }}
            若合唱歌词内嵌的分声部口型有变化，请同时上传更新后的分轨歌词。
          </template>
        </p>
        <p v-else-if="!multiple">将从曲库删除整首歌曲，删除后无法恢复。</p>
        <p v-else>
          仅删除所选版本，其余版本保留。<template v-if="choice === versions[0]?.filename">首个剩余版本将接替主版本。</template>删除后无法恢复。
        </p>
        <p v-if="fileError || editError" role="alert" class="text-destructive">{{ fileError || editError }}</p>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" :disabled="busy" @click="cancelEdit">取消</Button>
        <Button
          :variant="replacing ? 'default' : 'destructive'"
          :aria-describedby="editNoticeId"
          :disabled="!canConfirm"
          @click="confirmEdit"
        >
          <template v-if="replacing">{{ busy ? '替换中…' : '确认替换' }}</template>
          <template v-else>{{ busy ? '删除中…' : '确认删除' }}</template>
        </Button>
      </div>
    </DialogContent>
  </Dialog>

  <component
    :is="calibration"
    v-if="calibration && open && admin.isLoggedIn"
    v-model:open="showCalibration"
    @restore-focus="calibrationButton?.focus({ preventScroll: true })"
  />
  <MusicUploadDialog v-model:open="showUpload" @new-song="showNewSong" />
</template>

<style scoped>
:global(.record-room),
:global(.record-calibration),
:global(.record-delete) {
  --singer-accent: var(--accent);
  --paper: #f9f5ec;
  --body: #e9e1d4;
  --ink: #392f29;
  --sub: #736451;
  --trim: #bfaf9c;
  --accent: #a7422e;
  --ridge: #ffffff90;
}
:global(.record-room) {
  width: min(950px, 94vw);
  max-width: none;
  max-height: 92dvh;
  grid-template-rows: auto minmax(0, 1fr);
  border: 0;
  background: none;
  box-shadow: none;
  padding: 0;
  gap: 0;
  border-radius: 15px;
  color: var(--ink);
  isolation: isolate;
}
:global(.dark .record-room),
:global(.dark .record-calibration),
:global(.dark .record-delete) {
  --paper: #211f1f;
  --body: #39332e;
  --ink: #f8ebd7;
  --sub: #c5b4a3;
  --trim: #65594c;
  --accent: #ffad75;
  --ridge: #ffffff15;
}
:global(.record-delete) {
  --destructive: 3 68% 41%;
  --sub: #695a48;
  background: var(--paper);
  border-color: var(--trim);
  color: var(--ink);
  overflow-wrap: anywhere;
  scrollbar-width: thin;
}
:global(.dark .record-delete) {
  --destructive: 6 95% 77%;
  --destructive-foreground: 10 37% 13%;
}
:global(.record-delete[aria-busy="true"] .dialog-default-close) {
  visibility: hidden;
}
.version-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--trim);
  border-radius: 9px;
  padding: 10px 12px;
  cursor: pointer;
  font-size: 14px;
  accent-color: var(--accent);
}
.version-choice:has(:checked),
.version-choice:hover:has(:enabled) {
  background: var(--body);
  border-color: var(--accent);
}
.version-choice:has(:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.version-choice:has(:disabled),
.version-choice small {
  color: var(--sub);
}
.version-choice:has(:disabled) {
  cursor: default;
}
.version-choice .ai-mark {
  display: inline-block;
  margin-left: 3px;
  padding-inline: 3px;
  border: 1px solid currentColor;
  border-radius: 4px;
  color: var(--accent);
  font-size: 10px;
}
:global(.record-room.returning) {
  pointer-events: none !important;
  --cabinet-opacity: 0;
  --cabinet-fade: 140ms ease-in 0s;
  --platter-fade: 110ms;
}
:global(.record-room[data-state]) {
  animation: none !important;
}
:global(.record-room::before) {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  z-index: -1;
  background: var(--paper);
  box-shadow:
    0 28px 70px #110a0866,
    0 3px 0 var(--trim);
}
/* Only the cabinet fades. The shared record is still moving to or from its dock. */
.record-head,
.library,
.hardware,
.screen,
.keys,
.spindle::before,
:global(.record-room .dialog-default-close),
:global(.record-room::before) {
  opacity: var(--cabinet-opacity, 1);
  transition: opacity var(--cabinet-fade, 380ms ease var(--reveal-delay, 240ms));
  @starting-style {
    opacity: 0;
  }
}
:global(.record-room::before) {
  --reveal-delay: 210ms;
}
.record-head {
  display: flex;
  align-items: center;
  gap: 15px;
  border-radius: 15px 15px 0 0;
  padding: 10px 58px 10px 22px;
  background: linear-gradient(var(--ridge), transparent), var(--body);
  border-bottom: 1px solid var(--trim);
}
.keys small,
.screen small {
  font:
    12px Consolas,
    monospace;
  letter-spacing: 1.7px;
}
:global(.record-room .dialog-default-close) {
  top: 8px;
  right: 12px;
  color: var(--ink);
}
.library-body {
  display: grid;
  grid-template-columns: 44% 56%;
  min-height: 0;
}
.deck {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 18px;
  min-width: 0;
}
.hardware {
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: 0 0 0 15px;
  border-right: 1px solid var(--trim);
  background:
    repeating-linear-gradient(0deg, #ffffff09 0 1px, #42382808 1px 2px),
    linear-gradient(125deg, var(--ridge), #0001), var(--body);
}
.hardware::before,
.hardware::after {
  content: '';
  position: absolute;
  top: 12px;
  left: 12px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: linear-gradient(135deg, #a39785 44%, #554c42 45% 56%, #ddd6c7 57%);
  box-shadow:
    0 1px 1px #fff7,
    inset 0 1px 2px #1f160b55;
}
.hardware::after {
  left: auto;
  right: 12px;
}
.plinth {
  position: relative;
  aspect-ratio: 1.18;
  width: 100%;
  margin: auto;
  max-width: 54dvh;
}
.spindle {
  --groove-pitch: 1.05px;
  width: 76%;
  aspect-ratio: 1;
  position: absolute;
  left: 5%;
  top: 5.5%;
}
.spindle::before {
  content: '';
  position: absolute;
  inset: -8px;
  border-radius: 50%;
  background:
    radial-gradient(circle closest-side, #222225 94%, #0d0d10 94.5% 96%, transparent 96.5% 98%, #26262a 98.4% 99%, transparent 99.4%),
    conic-gradient(from 40deg, #575657, #e7e1d5 16%, #6e6d6d 28%, #b8b3a8 47%, #555254 62%, #eeeae0 82%, #575657);
  box-shadow:
    0 0 0 1px #514e4a,
    0 7px 11px 2px #211a1252;
  --reveal-delay: 330ms;
  transition-duration: var(--platter-fade, 300ms);
}
.screen {
  background: #282b27;
  color: #ffda97;
  padding: 10px 14px;
  box-shadow:
    inset 0 3px 4px #111b,
    0 1px 1px #fffa;
  border-radius: 6px;
  margin: 8px 7px;
  font:
    14px Consolas,
    monospace;
}
.screen input {
  min-width: 0;
  flex: 1;
  accent-color: #eb9d6c;
  height: 4px;
}
.keys {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 13px 7px 5px;
}
.keys button {
  display: grid;
  place-items: center;
  border-radius: 7px;
  width: 42px;
  height: 35px;
  color: #39332e;
  border: 1px solid #b1a699;
  box-shadow:
    0 3px 0 #9d9488,
    0 5px 6px #40382944,
    inset 0 1px #fff;
  background: linear-gradient(#fbf9f3, #dcd5c7);
}
.keys .play {
  background: linear-gradient(#c9694f, #a7432e);
  color: white;
  box-shadow:
    0 3px #873722,
    0 5px 6px #40382944,
    inset 0 1px #ffa392;
}
.keys button:active {
  transform: translateY(2px);
}
.keys small {
  color: var(--accent);
  margin-left: auto;
}
.library {
  min-width: 0;
  min-height: 0;
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  max-height: min(75dvh, 530px);
}
.index {
  display: flex;
  gap: 13px;
  align-items: center;
  margin-bottom: 13px;
  flex-wrap: wrap;
}
.library-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.library-actions > button:first-child {
  font-size: 13px;
  padding: 7px 9px;
  color: var(--accent);
  border: 1px solid var(--trim);
  border-radius: 8px;
}
.library-actions > button:first-child:hover { background: var(--body); }
.index:has(.library-actions) { gap: 9px; }
.index:has(.library-actions) input { flex-basis: 135px; }
.index b {
  font-size: 19px;
  font-weight: 650;
  letter-spacing: 0.04em;
  color: var(--accent);
}
.index input::placeholder {
  color: var(--sub);
}
.index input {
  margin-left: auto;
  flex: 0 1 164px;
  min-width: 128px;
  padding: 8px 12px;
  color: var(--ink);
  background: color-mix(in srgb, var(--body) 58%, transparent);
  border-radius: 8px;
  border: 1px solid transparent;
  transition: border-color 150ms, background-color 150ms;
  font-size: 13px;
}
.index input:focus {
  outline: none;
  background: var(--paper);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 12%, transparent);
}
@media (forced-colors: active) {
  .index input:focus { outline: 2px solid Highlight; }
}
.tracks {
  container-type: inline-size;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--sub) 48%, transparent) transparent;
  overscroll-behavior: contain;
  padding-right: 5px;
}
.tracks::-webkit-scrollbar { width: 5px; }
.tracks::-webkit-scrollbar-track { background: transparent; }
.tracks::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--sub) 48%, transparent);
  border-radius: 8px;
}
.track-time {
  color: var(--sub);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
@container (max-width: 460px) {
  .track-time { display: none; }
}
.tracks li {
  position: relative;
  border-bottom: 1px solid color-mix(in srgb, var(--trim), transparent 48%);
  padding: 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
}
.track-start {
  position: absolute;
  inset: 0;
  width: 100%;
  cursor: pointer;
  border-radius: 7px;
}
/* Native playback button spans the row. Version and management controls stay siblings. */
.tracks li > button:not(.track-start),
.tracks li > div:has(button),
.tracks li .singers {
  position: relative;
}
.tracks li > .min-w-0 { pointer-events: none; }
.tracks li .singers { pointer-events: auto; }
.tracks li:hover,
.tracks li:has(.track-start:focus-visible),
.tracks li.chosen {
  background: var(--body);
  border-radius: 7px;
  color: var(--accent);
}
.tracks li .text-foreground {
  color: inherit;
}
.tracks li .text-muted-foreground,
.index span {
  color: var(--sub);
}
.tracks li .h-12 {
  width: 42px;
  height: 42px;
  border-radius: 4px;
}
.tracks li button:disabled {
  opacity: 0.4;
}
.track-start:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
/* Keep the deck next to the track list in short landscape windows.
   A stacked full-width deck would push the final tracks below the screen. */
@media (min-width: 721px) and (max-height: 480px) {
  .deck { padding: 8px; }
  .plinth { max-width: clamp(78px, 100dvh - 240px, 50dvh); }
  .screen, .keys { margin-block: 3px; }
  .library { padding-block: 10px; }
}
@media (max-width: 720px) {
  .record-head {
    padding: 10px 48px 10px 15px;
  }
  :global(.record-room .dialog-default-close) {
    top: 4px;
    right: 6px;
  }
  .library-body {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }
  .deck {
    display: grid;
    grid-template-columns: 28% minmax(0, 1fr);
    padding: 12px;
  }
  .plinth {
    grid-row: span 2;
  }
  .hardware {
    border-radius: 0;
  }
  .library {
    padding: 10px;
    max-height: 50dvh;
  }
  .screen,
  .keys {
    margin: 4px;
  }
  .keys small {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .record-head,
  .library,
  .hardware,
  .screen,
  .keys,
  .spindle::before,
  :global(.record-room::before),
  :global(.record-room .dialog-default-close) {
    transition: none;
  }
}
</style>
