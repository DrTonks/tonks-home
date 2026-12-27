<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { isAxiosError } from 'axios'
import { RefreshCw } from 'lucide-vue-next'
import { api } from '@/api'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useMusicStore } from '@/stores/music'

const labels = {
  available: '可申请', waiting: '等待基础分析', pending: '排队中', working: '正在校准',
  review: '待复听', active: '已启用', disabled: '已停用', failed: '失败',
}
type Status = keyof typeof labels
type Action = 'enqueue' | 'retry' | 'approve' | 'disable'
interface Job {
  filename: string
  title: string
  artist: string
  version: string
  status: Status
  frameCount: number
}
type Intent = { action: Action; job: Job }
type ResponseData = { success: boolean; code?: string; jobs?: Job[] }

const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ restoreFocus: [] }>()
const music = useMusicStore()
const heading = ref<HTMLElement>()
const search = ref('')
const jobs = shallowRef<Job[]>([])
const selection = shallowRef<Intent>()
const heard = ref(false)
const busy = ref(false)
const saving = ref(false)
const notice = ref('')
const error = ref('')
let controller: AbortController | undefined
let trigger: HTMLElement | null = null

const filtered = computed(() => {
  const query = search.value.toLowerCase().trim()
  return jobs.value.filter(job =>
    [job.title, job.artist, job.filename, labels[job.status]].some(text => text.toLowerCase().includes(query)),
  )
})

const confirmations = {
  enqueue: '申请校准', retry: '重新校准', approve: '确认启用', disable: '确认停用',
}
const messages = {
  enqueue: '已提交校准申请。', retry: '已重新提交校准。', approve: '已启用校准结果。', disable: '已停用校准。',
}

function valid(job: Job) {
  return !!job && !!job.filename && typeof job.filename === 'string' &&
    typeof job.title === 'string' && typeof job.artist === 'string' &&
    Object.prototype.hasOwnProperty.call(labels, job.status) && typeof job.version === 'string' && /^[a-f0-9]{32}$/i.test(job.version)
}

function cancel() {
  selection.value = undefined
  heard.value = false
  void nextTick(() => (trigger?.isConnected ? trigger : heading.value)?.focus({ preventScroll: true }))
}

function choose(job: Job, action: Action, event: MouseEvent) {
  if (busy.value || selection.value) return
  trigger = event.currentTarget as HTMLElement
  if (action === 'enqueue' || (action === 'retry' && job.status !== 'review')) {
    void refresh({ job, action })
    return
  }
  selection.value = { job, action }
  heard.value = false
  void nextTick(() => heading.value?.focus({ preventScroll: true }))
}

function close() {
  if (saving.value) return
  if (selection.value) cancel()
  else open.value = false
}

function message(code: string | undefined) {
  if (code === 'not authorized') return '管理员登录已失效，请重新登录。'
  if (code === 'conflict') return '任务已更新，请刷新后重新核对版本。'
  return '无法确认最新状态，请刷新任务列表后再操作。'
}

// A version belongs to a specific state. Never reuse an old approval after a
// conflict or an ambiguous network error, even if the recording has not changed.
async function refresh(intent?: Intent) {
  if (busy.value || !open.value || (intent?.action === 'approve' && !heard.value)) return
  const request = new AbortController()
  controller = request
  busy.value = true
  saving.value = !!intent
  error.value = notice.value = ''
  try {
    if (intent) {
      const { action, job: { filename, version } } = intent
      const { data } = await api.post<ResponseData>('/music/calibration', { action, filename, version }, { signal: request.signal })
      if (request.signal.aborted) return
      if (data?.success !== true) {
        error.value = message(data?.code)
        jobs.value = []
        return
      }
      notice.value = messages[action]
      await music.fetchList(true, '校准已保存，曲库刷新失败，请稍后刷新页面。')
      if (request.signal.aborted) return
    }
    const { data } = await api.post<ResponseData>('/music/calibration', { action: 'list' }, { signal: request.signal })
    if (request.signal.aborted) return
    if (data?.success !== true || !Array.isArray(data.jobs) || !data.jobs.every(valid) ||
        new Set(data.jobs.map(job => job.filename)).size !== data.jobs.length) {
      error.value = message(data?.code)
      jobs.value = []
      return
    }
    jobs.value = data.jobs
  } catch (cause) {
    if (request.signal.aborted) return
    const status = isAxiosError(cause) ? cause.response?.status : undefined
    error.value = message(status === 401 || status === 403 ? 'not authorized' : status === 409 ? 'conflict' : undefined)
    jobs.value = []
  } finally {
    if (!request.signal.aborted) {
      busy.value = saving.value = false
      if (intent) cancel()
    }
  }
}

watch(open, visible => {
  controller?.abort()
  busy.value = saving.value = heard.value = false
  selection.value = undefined
  trigger = null
  jobs.value = []
  search.value = error.value = notice.value = ''
  if (visible) void refresh()
}, { immediate: true })
onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <Dialog :open="open" @update:open="close">
    <DialogContent
      class="record-calibration w-[min(94vw,620px)] max-w-none rounded-2xl"
      :aria-busy="busy"
      @open-auto-focus.prevent="heading?.focus({ preventScroll: true })"
      @close-auto-focus.prevent="emit('restoreFocus')"
    >
      <header ref="heading" tabindex="-1" class="outline-none">
        <DialogTitle class="font-semibold text-lg">歌词校准</DialogTitle>
        <DialogDescription class="text-sm mt-1 text-[color:var(--sub)]">
          {{ selection ? '请核对歌曲、歌手和本次任务版本。' : '仅列出支持自动校准的录音，按歌手版本分别处理。' }}
        </DialogDescription>
      </header>
      <div v-show="!selection" class="tasks">
        <div class="tools">
          <input v-model="search" type="search" placeholder="搜索歌曲、歌手或状态" aria-label="搜索校准任务" />
          <button :disabled="busy" @click="refresh()">
            <RefreshCw :size="15" :class="{ 'motion-safe:animate-spin': busy }" />
            刷新
          </button>
        </div>
        <p v-if="error" role="alert" class="feedback">{{ error }}</p>
        <p v-else-if="notice" role="status" class="feedback">{{ notice }}</p>
        <p v-if="!jobs.length && busy" role="status" class="muted">读取任务中…</p>
        <p v-else-if="!filtered.length && !error" class="muted">
          {{ jobs.length ? '没有匹配的任务' : '暂无可校准的歌曲' }}
        </p>
        <ul v-else-if="filtered.length" aria-label="校准任务">
          <li v-for="job in filtered" :key="job.filename">
            <div class="song" :title="job.filename">
              <b>{{ job.title || job.filename }}</b>
              <small>{{ job.artist || '未知歌手' }}</small>
            </div>
            <span class="state" :data-status="job.status">{{ labels[job.status] }}</span>
            <div class="actions">
              <button v-if="job.status === 'available'" :disabled="busy" @click="choose(job, 'enqueue', $event)">申请校准</button>
              <button v-if="job.status === 'review'" class="primary" :disabled="busy" @click="choose(job, 'approve', $event)">复核</button>
              <button v-if="['failed', 'disabled', 'review'].includes(job.status)" :disabled="busy" @click="choose(job, 'retry', $event)">
                {{ job.status === 'review' ? '重做' : '重试' }}
              </button>
              <button v-if="['pending', 'working', 'failed', 'review', 'active'].includes(job.status)" :disabled="busy" @click="choose(job, 'disable', $event)">
                {{ job.status === 'active' ? '撤回' : '停用' }}
              </button>
            </div>
          </li>
        </ul>
      </div>
      <div v-if="selection" class="confirmation">
        <div class="details">
          <b>{{ selection.job.title }} · {{ selection.job.artist }}</b>
          <small>{{ selection.job.filename }}</small>
          <small>版本 {{ selection.job.version }}</small>
        </div>
        <template v-if="selection.action === 'approve'">
          <p>请在本地校准台复听同一版本，检查句尾、间奏和口型。启用后访客也会使用这份结果。</p>
          <label><input v-model="heard" type="checkbox" :disabled="busy" />已在本地复听并核对这个版本</label>
        </template>
        <p v-else-if="selection.action === 'retry'">重新校准会放弃本次待复听结果，确定继续吗？</p>
        <p v-else>停用后将使用原始歌词和口型，未完成的校准也会取消。确定继续吗？</p>
        <div class="actions">
          <button :disabled="busy" @click="cancel">取消</button>
          <button class="primary" :disabled="busy || (selection.action === 'approve' && !heard)" @click="refresh(selection)">
            {{ busy ? '提交中…' : confirmations[selection.action] }}
          </button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
:global(.record-calibration) {
  display: flex;
  flex-direction: column;
  max-height: 88dvh;
  gap: 12px;
  padding: 20px;
  background: var(--paper);
  color: var(--ink);
  border-color: var(--trim);
  font-size: 14px;
}
.record-calibration header { padding-right: 32px; }
.tools, .actions, .confirmation label { display: flex; align-items: center; gap: 8px; }
.tools input {
  flex: 1; min-width: 0; padding: 8px 12px;
  background: var(--body); border-radius: 8px; font-size: 13px;
}
.tools input::placeholder, .muted, small { color: var(--sub); }
.tools button, .actions button {
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 13px; min-height: 34px; padding: 4px 10px; gap: 6px;
  border-radius: 8px; border: 1px solid var(--trim); white-space: nowrap;
}
.actions { gap: 5px; justify-content: flex-end; }
.actions button:hover, .tools button:hover { background: var(--body); }
.actions button.primary { background: var(--accent); border-color: var(--accent); color: var(--paper); }
.actions button:disabled, .tools button:disabled { opacity: .5; cursor: default; }
.feedback { padding: 8px 12px; border-radius: 8px; background: var(--body); color: var(--accent); }
.tasks { min-height: 0; display: flex; flex-direction: column; gap: 10px; }
.tasks ul, .confirmation {
  overflow-y: auto; overscroll-behavior: contain;
  scrollbar-width: thin; scrollbar-color: var(--trim) transparent;
}
.tasks li {
  display: grid; grid-template-columns: minmax(0, 1fr) auto 178px; gap: 8px;
  align-items: center; border-top: 1px solid var(--trim); padding: 10px 6px;
}
.song, .details { display: grid; gap: 2px; overflow-wrap: anywhere; }
small { font-size: 12px; }
.state { font-size: 12px; color: var(--sub); }
.state:is([data-status="review"], [data-status="active"], [data-status="failed"]) {
  color: var(--accent); font-weight: 650;
}
.confirmation { display: grid; gap: 16px; }
.details { background: var(--body); padding: 12px; border-radius: 10px; }
.confirmation label { cursor: pointer; accent-color: var(--accent); padding: 3px; }
@media (max-width: 540px) {
  .tasks li { grid-template-columns: minmax(0, 1fr) auto; }
  .tasks .actions:not(:empty) { grid-column: 1 / -1; }
  .tasks .actions:empty { display: none; }
}
</style>