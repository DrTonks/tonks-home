<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import { LoaderCircle } from 'lucide-vue-next'
import { AdminLoginDialog } from '@/components/auth'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { communityModule } from '@/lib/dialogPreload'
import { useCommunityRooms } from './useCommunityRooms'

const open = defineModel<boolean>('open')
const loginOpen = ref(false)
const section = ref<'comments' | 'applications'>('comments')

function focusDialogSurface(event: Event) {
  event.preventDefault()
  requestAnimationFrame(() => {
    document
      .querySelector<HTMLElement>('.qq-community-window[data-state="open"]')
      ?.focus({ preventScroll: true })
  })
}

const workspace = shallowRef<typeof import('./CommunityPanel.vue').default>()
const workspaceError = ref(false)
async function loadWorkspace() {
  workspaceError.value = false
  try {
    workspace.value = (await communityModule.load()).default
  } catch {
    workspaceError.value = true
  }
}

watch(open, (visible) => {
  if (!visible) return
  if (!workspace.value) void loadWorkspace()
  section.value = 'comments'
}, { immediate: true })

const rooms = useCommunityRooms(() => !!open.value && section.value === 'comments')
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      tabindex="-1"
      :class="`qq-community-window grid h-[min(92dvh,900px)] w-[calc(100vw-0.75rem)] max-w-[1280px] grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden border-border/70 p-0 focus:outline-none sm:w-[calc(100vw-1.5rem)] ${section === 'comments' && workspace ? 'qq-community-window--chat' : ''}`"
      @open-auto-focus="focusDialogSurface"
      @close-auto-focus="rooms.releaseClosed"
    >
      <DialogHeader v-if="section === 'comments'" class="sr-only">
        <DialogTitle>留言群聊</DialogTitle>
        <DialogDescription>About、Friends 与 Feedback 群聊</DialogDescription>
      </DialogHeader>

      <div v-if="section === 'comments' && !workspace" class="grid place-content-center justify-items-center gap-3 text-sm text-muted-foreground" role="status">
        <template v-if="workspaceError">
          <span>评论加载失败，请检查网络。</span>
          <Button variant="outline" @click="loadWorkspace">重试</Button>
        </template>
        <template v-else>
          <LoaderCircle class="h-6 w-6 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span>正在打开评论…</span>
        </template>
      </div>

      <component v-else :is="workspace" v-model:section="section" :rooms="rooms"
        :active="!!open" @login="loginOpen = true" @close="open = false" />
    </DialogContent>
  </Dialog>

  <AdminLoginDialog v-model:open="loginOpen" />
</template>

<style scoped>
.qq-community-window {
  background: hsl(var(--background));
  box-shadow:
    0 28px 80px hsl(var(--foreground) / 0.22),
    0 2px 12px hsl(var(--foreground) / 0.08);
}

:global(.qq-community-window--chat > .dialog-default-close) {
  display: none;
}
</style>
