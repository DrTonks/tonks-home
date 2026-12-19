<script setup lang="ts">
import { usePanelFeedback } from '@/components/layout/pet/usePanelSpeaker'
import { isLocalEvent, useVisitorCalendar } from '@/stores/visitorCalendar'
import { VISITOR_BIRTHDAY } from '@/lib/visitorBirthday'
import { ref, computed, watch } from 'vue'
import { Trash2, Plus, CalendarDays, Pencil, Monitor } from 'lucide-vue-next'
import { useCalendarStore } from '@/stores/calendar'
import { useAdminStore } from '@/stores/admin'
import type { CalendarEvent, EventType } from '@/api/calendar'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

const props = defineProps<{
  date: string | null
  events: CalendarEvent[]
  holidays: string[]
}>()

const open = defineModel<boolean>('open')

const emit = defineEmits<{ changed: [] }>()

const store = useCalendarStore()
const admin = useAdminStore()

const visitor = useVisitorCalendar()
const editing = ref<string | null>(null)
const publish = ref(false)
const titleInput = ref<HTMLInputElement>()
const newEventName = ref('')
const newEventType = ref<EventType>('personal')
const isSaving = ref(false)

const feedback = usePanelFeedback('calendar', () =>
  !!open.value && !editing.value && !publish.value && !newEventName.value && !visitor.error)

const dateLabel = computed(() => {
  if (!props.date) return ''
  const d = new Date(`${props.date}T00:00:00`)
  const weekday = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()]
  return `${props.date} · ${weekday}`
})

function resetForm() {
  editing.value = null
  publish.value = false
  newEventName.value = ''
  newEventType.value = 'personal'
}
watch([open, () => admin.isLoggedIn], resetForm)

function editLocal(event: CalendarEvent) {
  publish.value = false
  editing.value = event.id
  newEventName.value = event.name
  newEventType.value = event.type
  titleInput.value?.focus()
}

function typeColor(type: string): string {
  if (type === 'work') return 'hsl(var(--color-event-work))'
  if (type === 'personal') return 'hsl(var(--color-mint))'
  return 'hsl(var(--color-silver))'
}

function typeLabel(type: string): string {
  if (type === 'work') return '工作'
  if (type === 'personal') return '个人'
  return '节日'
}

async function addEvent() {
  if (!props.date || !newEventName.value.trim() || isSaving.value) return
  if (editing.value || !publish.value || !admin.isLoggedIn) {
    if (visitor.update(editing.value, {
      date: props.date, name: newEventName.value, type: newEventType.value,
    })) {
      resetForm()
      feedback.saved()
    }
    return
  }
  isSaving.value = true
  try {
    await store.addEvent({
      date: props.date,
      name: newEventName.value.trim(),
      type: newEventType.value,
    })
    resetForm()
    emit('changed')
  } finally {
    isSaving.value = false
  }
}

async function removeEvent(id: string) {
  if (isLocalEvent(id)) {
    if (visitor.update(id)) {
      feedback.cancel()
      if (id === editing.value) resetForm()
    }
    return
  }
  if (!admin.isLoggedIn || id === VISITOR_BIRTHDAY) return
  await store.deleteEvent(id)
  emit('changed')
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent data-pet-panel="calendar" class="max-w-sm max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{{ dateLabel }}</DialogTitle>
        <DialogDescription v-if="events.length || holidays.length">
          {{ holidays.length ? holidays.join(' · ') + (events.length ? ' | ' + events.length + ' 个事件' : '') : events.length + ' 个事件' }}
        </DialogDescription>
        <DialogDescription v-else>当日暂无事件</DialogDescription>
      </DialogHeader>

      <!-- 节日 -->
      <div v-if="holidays.length" class="space-y-1.5 mb-2">
        <div v-for="(h, i) in holidays" :key="i" class="flex items-center gap-2 p-2 rounded-md bg-amber-500/10 border border-amber-500/20">
          <CalendarDays class="h-4 w-4 shrink-0 text-brand-amber" aria-hidden="true" />
          <span class="flex-1 text-sm font-medium text-amber-700 dark:text-amber-400 truncate">{{ h }}</span>
        </div>
      </div>

      <!-- 已有事件 -->
      <div v-if="events.length" class="space-y-1.5">
        <div
          v-for="e in events"
          :key="e.id"
          class="flex items-center gap-2 p-2 rounded-md bg-muted"
        >
          <span
            class="w-1.5 h-1.5 rounded-full shrink-0"
            :style="{ background: typeColor(e.type) }"
          />
          <span class="flex-1 min-w-0 text-sm text-foreground break-words">{{ e.name }}</span>
          <span class="text-[10px] text-muted-foreground uppercase tracking-wider">
            {{ e.id === VISITOR_BIRTHDAY || isLocalEvent(e.id) ? '本地' : typeLabel(e.type) }}
          </span>
          <Button
            v-if="isLocalEvent(e.id)" variant="ghost" size="icon-sm" class="h-7 w-7 shrink-0"
            aria-label="编辑本地事项" @click="editLocal(e)"
          >
            <Pencil class="h-3.5 w-3.5" />
          </Button>
          <Button
            v-if="isLocalEvent(e.id) || (admin.isLoggedIn && e.id !== VISITOR_BIRTHDAY)"
            variant="ghost"
            size="icon-sm"
            class="h-6 w-6 shrink-0 hover:text-destructive"
            aria-label="删除事件"
            @click="removeEvent(e.id)"
          >
            <Trash2 class="h-3 w-3" />
          </Button>
        </div>
      </div>

      <div class="border-t border-border pt-3 mt-2">
        <div class="flex items-center gap-2 text-xs font-medium text-foreground mb-2">
          <Monitor v-if="!publish" class="h-3.5 w-3.5" />
          {{ publish ? '添加公开事项' : editing ? '编辑本地事项' : '添加本地事项' }}
          <button v-if="admin.isLoggedIn && !editing && !newEventName && !isSaving" class="ml-auto text-primary" @click="publish = !publish">
            {{ publish ? '切换到本地' : '切换到公开' }}
          </button>
          <button v-if="editing" class="ml-auto text-primary" @click="resetForm">取消编辑</button>
        </div>
        <p class="text-xs text-muted-foreground mb-3">
          {{ publish ? '保存后所有访客都能看到。' : '仅保存在此浏览器，清除站点数据后会丢失。' }}
        </p>
        <p v-if="visitor.error && !publish" role="alert" class="text-xs text-destructive mb-2">{{ visitor.error }}</p>
        <div class="space-y-2">
          <input
            ref="titleInput"
            v-model="newEventName"
            :maxlength="publish ? undefined : 64"
            :disabled="isSaving"
            autocomplete="off"
            aria-label="事项名称"
            type="text"
            class="w-full px-3 py-2 text-sm bg-background/60 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
            placeholder="事项名称"
            @keydown.enter.prevent="!$event.isComposing && addEvent()"
          />
          <div class="flex gap-1.5">
            <button
              v-for="t in (['personal', 'work', 'holiday'] as EventType[])"
              :key="t"
              class="flex-1 py-1.5 text-[11px] rounded-md border transition-all duration-fast"
              :class="
                newEventType === t
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-background/60 border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
              "
              @click="newEventType = t"
            >
              {{ typeLabel(t) }}
            </button>
          </div>
          <Button
            :disabled="!newEventName.trim() || isSaving"
            size="sm"
            class="w-full"
            @click="addEvent"
          >
            <Plus class="h-3.5 w-3.5" />
            {{ isSaving ? '保存中…' : publish ? '公开发布' : editing ? '保存修改' : '保存到本地' }}
          </Button>
        </div>
      </div>

      <DialogFooter>
        <DialogClose as-child>
          <Button variant="ghost">关闭</Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
