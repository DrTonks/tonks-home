<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { BookOpen } from 'lucide-vue-next'
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { readDiary } from '@/api/diary'
import { diaryModule } from '@/lib/dialogPreload'
import { useAdminStore } from '@/stores/admin'
import type DiaryNotebook from './DiaryNotebook.vue'

const props = defineProps<{ initialDay?: string; active: boolean }>()
const admin = useAdminStore()
const notebook = ref<InstanceType<typeof DiaryNotebook>>()
const ready = shallowRef<{ component: typeof DiaryNotebook; book: Awaited<ReturnType<typeof readDiary>> }>()
const failed = ref(false)
let request: AbortController | undefined

// Keep a single focus trap, animation and pet target while the pages load.
async function openBook() {
  request?.abort()
  request = new AbortController()
  const { signal } = request
  failed.value = false
  try {
    const [module, book] = await Promise.all([diaryModule.load(), readDiary(signal)])
    if (!signal.aborted) ready.value = { component: module.default, book }
  } catch {
    if (!signal.aborted) failed.value = true
  }
}

watch(() => props.active, (active, _, cleanup) => {
  if (!active || ready.value) return
  void openBook()
  cleanup(() => request?.abort())
}, { immediate: true })
defineExpose({
  canClose: () => notebook.value?.canClose() ?? true,
  reading: computed(() => notebook.value?.reading ?? null),
})

function focusHeading(event: Event) {
  const dialog = event.currentTarget
  if (!(dialog instanceof HTMLElement)) return
  const title = dialog.querySelector<HTMLElement>('[data-diary-title]')
  if (!title) return
  event.preventDefault()
  title.focus({ preventScroll: true })
}
</script>

<template>
  <DialogContent data-pet-panel="diary" class="diary-book" data-community-overlay-root @open-auto-focus="focusHeading" @keydown="notebook?.onArrow($event)" @escape-key-down="notebook?.onEscape($event)">
    <div class="diary-heading">
      <BookOpen :size="18" aria-hidden="true" />
      <DialogTitle data-diary-title tabindex="-1">日记</DialogTitle>
    </div>
    <DialogDescription class="sr-only">按日期阅读日记，可用左右方向键翻页。</DialogDescription>
    <component v-if="ready" :is="ready.component" ref="notebook" :book="ready.book"
      :active="props.active" :initial-day="props.initialDay" />
    <template v-else>
      <div class="diary-leaves" :aria-busy="!failed">
        <p v-if="failed" class="diary-empty" role="alert">
          日记暂时无法读取。<button type="button" class="underline" @click="openBook">重试</button>
        </p>
        <p v-else class="diary-empty" role="status">正在翻开日记…</p>
      </div>
      <!-- Reserve the height of pagination and the optional editor toolbar. -->
      <div aria-hidden="true" class="diary-nav invisible"><button disabled /></div>
      <div v-if="admin.isLoggedIn" aria-hidden="true" class="diary-tools invisible"><button disabled /></div>
    </template>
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
.diary-empty { padding: 1.7rem 0; color: var(--pencil); }
.diary-nav { justify-content: space-between; border-top: 1px dashed var(--rule); padding-top: .4rem; }
.diary-book button { border-radius: .3rem; }
.diary-nav button, .diary-tools button, .diary-error button { min-height: 2rem; padding: .2rem .45rem; }
</style>
