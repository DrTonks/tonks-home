<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen } from 'lucide-vue-next'
import { Card } from '@/components/ui/card'
import { DialogTrigger } from '@/components/ui/dialog'
import { diaryModule } from '@/lib/dialogPreload'

defineOptions({ inheritAttrs: false })
defineProps<{ compact?: boolean }>()
const diaryEvents = diaryModule.useTriggerEvents()

function activate(event: KeyboardEvent) {
  if (!event.repeat) (event.currentTarget as HTMLElement).click()
}

const now = new Date()

const weekdayCN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const weekdayShort = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

const weekday = computed(() => weekdayCN[now.getDay()])
const weekdayEn = computed(() => weekdayShort[now.getDay()])
const monthDay = computed(() => `${now.getMonth() + 1}月${now.getDate()}日`)
</script>

<template>
  <DialogTrigger v-if="compact" as-child>
    <button v-on="diaryEvents" type="button" class="card-action-hint" aria-label="打开日记"><BookOpen :size="12" />打开日记</button>
  </DialogTrigger>
  <DialogTrigger v-else as-child>
    <Card v-bind="$attrs" v-on="diaryEvents" class="interactive-card-outline w-[clamp(140px,10vw,180px)] p-3 flex flex-col justify-center cursor-pointer"
      role="button" tabindex="0" aria-label="打开日记"
      @keydown.enter.prevent="activate" @keydown.space.prevent="activate">
      <span class="card-action-hint card-action-hint--floating right-0" aria-hidden="true"><BookOpen :size="12" />打开日记</span>
      <p class="font-heavy text-[11px] text-brand-mint-deep tracking-[0.2em]">{{ weekdayEn }}</p>
      <p class="font-kai text-base font-medium text-foreground mt-0.5">{{ weekday }}</p>
      <p class="font-heavy text-lg font-bold text-brand-sky mt-1 tabular-nums">{{ monthDay }}</p>
    </Card>
  </DialogTrigger>
</template>
