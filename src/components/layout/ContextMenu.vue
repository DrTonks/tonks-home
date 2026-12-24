<script setup lang="ts">
/**
 * 通用右键菜单 — 主题自适应，自动定位在点击位置。
 * - 点击菜单项 / 外部 / Escape → 消失
 * - 3 秒无操作自动消失
 */
import { ref, watch, type Component } from 'vue'

export interface ContextMenuItem {
  label: string
  icon?: string | Component
  action: () => void
  disabled?: boolean
}

const props = defineProps<{
  items: ContextMenuItem[]
  x: number
  y: number
  show: boolean
  host?: HTMLElement
}>()

const emit = defineEmits<{ close: [] }>()

const menuRef = ref<HTMLElement | null>(null)
const adjX = ref(0)
const adjY = ref(0)

let dismissTimer: ReturnType<typeof setTimeout> | null = null

function resetDismissTimer() {
  if (dismissTimer) clearTimeout(dismissTimer)
  dismissTimer = setTimeout(() => emit('close'), 3000)
}

function handleClickOutside(e: MouseEvent) {
  if (menuRef.value && !menuRef.value.contains(e.target as Node)) {
    emit('close')
  }
}

function handleEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  // Inside a native dialog Escape belongs to the innermost menu first.
  if (props.host) e.preventDefault()
  emit('close')
}

function adjustPosition() {
  const menu = menuRef.value
  if (!menu) return
  // Measure the final box, independent of the entrance scale(0.92).
  const viewport = document.documentElement
  adjX.value = Math.max(8, Math.min(props.x, viewport.clientWidth - menu.offsetWidth - 8))
  adjY.value = Math.max(8, Math.min(props.y, viewport.clientHeight - menu.offsetHeight - 8))
}

// Reposition on another right-click and when labels or viewport size change.
watch([() => props.show, () => props.x, () => props.y], ([show], _, onCleanup) => {
  if (!show || !menuRef.value) return
  resetDismissTimer()
  adjustPosition()
  const observer = new ResizeObserver(adjustPosition)
  observer.observe(menuRef.value)
  window.addEventListener('resize', adjustPosition)
  document.addEventListener('click', handleClickOutside, true)
  // A right-click on the other pet does not dispatch a click event.
  document.addEventListener('contextmenu', handleClickOutside, true)
  document.addEventListener('keydown', handleEscape)
  onCleanup(() => {
    observer.disconnect()
    window.removeEventListener('resize', adjustPosition)
    document.removeEventListener('click', handleClickOutside, true)
    document.removeEventListener('contextmenu', handleClickOutside, true)
    document.removeEventListener('keydown', handleEscape)
    if (dismissTimer) clearTimeout(dismissTimer)
    dismissTimer = null
  })
}, { flush: 'post' })
</script>

<template>
  <Teleport :to="host ?? 'body'">
    <Transition name="ctx-fade">
      <div
        v-if="show"
        ref="menuRef"
        class="ctx-menu fixed z-[100] min-w-[140px] rounded-lg border border-border bg-popover shadow-xl py-1 select-none"
        :style="{ left: `${adjX}px`, top: `${adjY}px` }"
        @mousemove="resetDismissTimer"
        @scroll="resetDismissTimer"
        @contextmenu.prevent
      >
        <button
          v-for="item in items"
          :key="item.label"
          class="ctx-item flex items-center gap-2 w-full px-3 py-2 text-sm text-left transition-colors hover:bg-primary/10 disabled:opacity-40 disabled:cursor-not-allowed"
          :class="item.disabled ? 'text-muted-foreground' : 'text-foreground'"
          :disabled="item.disabled"
          @click="item.disabled ? undefined : item.action(); emit('close')"
        >
          <template v-if="item.icon">
            <span v-if="typeof item.icon === 'string'" class="text-xs leading-none">{{ item.icon }}</span>
            <component v-else :is="item.icon" class="h-3.5 w-3.5" />
          </template>
          <span>{{ item.label }}</span>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ctx-menu {
  width: max-content;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px);
  overflow-y: auto;
  overscroll-behavior: contain;
  transform-origin: top left;
}
.ctx-fade-enter-active {
  transition: opacity 0.12s ease-out, transform 0.12s ease-out;
}
.ctx-fade-leave-active {
  transition: opacity 0.08s ease-in, transform 0.08s ease-in;
}
.ctx-fade-enter-from {
  opacity: 0;
  transform: scale(0.92);
}
.ctx-fade-leave-to {
  opacity: 0;
  transform: scale(0.95);
}
.ctx-item {
  font-family: inherit;
  cursor: pointer;
}
</style>
