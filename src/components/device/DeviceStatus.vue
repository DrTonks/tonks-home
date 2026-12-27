<script setup lang="ts">
import { ref } from 'vue'
import { RefreshCw, Terminal } from 'lucide-vue-next'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useDeviceSummary } from '@/composables/useDeviceSummary'
import { cn } from '@/lib/utils'
import type { RecommendationCategory } from '@/api/recommendations'
import StatusDot from './StatusDot.vue'
import StatusConsoleDialog from './StatusConsoleDialog.vue'

const { isRefreshing, refresh, currentState, timestamp, relativeTime, absoluteTime } = useDeviceSummary()
const trigger = ref<InstanceType<typeof Card>>()
const consoleVisible = ref(false)
const startInInbox = ref<RecommendationCategory | 'all'>()
function restoreInboxFocus(event: Event) {
  if (!startInInbox.value || consoleVisible.value) return
  startInInbox.value = undefined
  // The original recommendation may have left the viewport while the inbox was open.
  const card = trigger.value?.$el
  if (card instanceof HTMLElement && card.isConnected && !card.closest('[inert]')) {
    event.preventDefault()
    card.focus({ preventScroll: true })
  }
}
defineExpose({
  openInbox(category?: RecommendationCategory) {
    startInInbox.value = category ?? 'all'
    consoleVisible.value = true
  },
})


</script>

<template>
  <Card
    ref="trigger"
    class="interactive-card-outline w-[clamp(220px,18vw,280px)] p-5 relative group cursor-pointer status-card-trigger"
    role="button"
    tabindex="0"
    aria-haspopup="dialog"
    :aria-expanded="consoleVisible"
    aria-label="打开个人状态控制台"
    @click="consoleVisible = true"
    @keydown.enter.prevent="consoleVisible = true"
    @keydown.space.prevent="consoleVisible = true"
  >
    <!-- 标题 + 刷新按钮 -->
    <div class="flex items-center justify-between mb-4">
      <h2 class="font-kai text-base font-medium tracking-wider text-brand-sky-deep">在干什么？</h2>
      <Button
        variant="ghost"
        size="icon-sm"
        :disabled="isRefreshing"
        class="opacity-50 group-hover:opacity-100 transition-opacity h-7 w-7"
        aria-label="刷新状态"
        @click.stop="refresh"
      >
        <RefreshCw :class="cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')" />
      </Button>
    </div>

    <!-- 状态点 + 应用名 -->
    <div class="flex items-center gap-2.5 mb-3 justify-center sm:justify-start">
      <StatusDot :color="currentState.color" :pulse="currentState.pulse" />
      <span
        class="font-heavy text-xl font-bold tracking-tight transition-colors duration-normal"
        :style="{ color: currentState.color }"
      >
        {{ currentState.appName }}
      </span>
    </div>

    <!-- 描述 -->
    <p
      class="text-[13px] leading-relaxed text-muted-foreground line-clamp-2 mb-4 min-h-[2.6em] text-center sm:text-left"
    >
      {{ currentState.desc }}
    </p>

    <!-- 时间 -->
    <div class="text-[11px] text-muted-foreground/70 tabular-nums flex items-center gap-1.5">
      <span v-if="relativeTime">{{ relativeTime }} ·</span>
      <span>{{ absoluteTime }}</span>
    </div>
    <span class="card-action-hint card-action-hint--floating status-action-hint" aria-hidden="true">
      <Terminal class="h-3 w-3" />
      打开终端
    </span>
  </Card>
  <StatusConsoleDialog
    :visible="consoleVisible"
    :start-in-inbox="startInInbox"
    :status="currentState"
    :timestamp="timestamp"
    @close="consoleVisible = false"
    @restore-focus="restoreInboxFocus"
  />
</template>

<style scoped>
.status-action-hint {
  right: 2rem;
}
.status-card-trigger:hover {
  box-shadow: 0 10px 30px hsl(var(--color-sky-deep) / 0.11);
}
</style>
