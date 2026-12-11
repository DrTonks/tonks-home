<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check } from 'lucide-vue-next'

const props = defineProps<{ dates: string[]; current?: string }>()
const emit = defineEmits<{ choose: [day: string] }>()
const host = ref<HTMLElement>()
const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'UTC' })
const months = computed(() => {
  const groups = new Map<string, string[]>()
  for (const day of props.dates) {
    const month = day.slice(0, 7)
    const group = groups.get(month)
    if (group) group.push(day)
    else groups.set(month, [day])
  }
  return groups
})

onMounted(() => {
  const active = host.value?.querySelector<HTMLButtonElement>('[aria-current="date"]')
    ?? host.value?.querySelector<HTMLButtonElement>('button')
  active?.focus({ preventScroll: true })
  active?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <section ref="host" class="diary-index" aria-label="日记目录">
    <div v-for="[month, days] in months" :key="month" class="index-month">
      <h3>{{ month.slice(0, 4) }} 年 {{ Number(month.slice(5)) }} 月</h3>
      <div class="index-days">
        <button v-for="day in days" :key="day" type="button" :aria-label="day"
          :aria-current="day === current ? 'date' : undefined" @click="emit('choose', day)">
          <span>{{ Number(day.slice(8)) }} 日</span>
          <small>{{ weekday.format(new Date(day)) }}</small>
          <Check v-if="day === current" :size="13" aria-hidden="true" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.diary-index { overflow-y: auto; overscroll-behavior: contain; padding: .2rem .25rem; }
.index-month + .index-month { margin-top: .8rem; }
.index-month h3 { display: flex; align-items: center; gap: .6rem; margin: 0 0 .4rem; font-size: .75rem; font-weight: 600; color: var(--pencil); }
.index-month h3::after { content: ''; flex: 1; border-top: 1px solid var(--rule); }
.index-days { display: grid; grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr)); gap: .35rem; }
.index-days button { display: flex; align-items: baseline; gap: .25rem; padding: .4rem; border: 1px solid var(--rule); text-align: left; font-variant-numeric: tabular-nums; }
.index-days button[aria-current] { border-color: var(--pencil); background: color-mix(in srgb, var(--pencil) 12%, var(--paper)); }
.index-days button span { font-size: .85rem; font-weight: 600; white-space: nowrap; }
.index-days small { font-size: .67rem; color: var(--pencil); white-space: nowrap; }
.index-days svg { align-self: center; flex-shrink: 0; }
</style>
