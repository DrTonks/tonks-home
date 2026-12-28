import { onScopeDispose } from 'vue'

function canPreload() {
  const network = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }
  ).connection
  return (
    !document.hidden &&
    navigator.onLine !== false &&
    !network?.saveData &&
    !network?.effectiveType?.includes('2g')
  )
}

// Share the module across all triggers and the dialog. Data stays scoped to each opening.
export function createDialogModule<T>(importModule: () => Promise<T>) {
  let cached: Promise<T> | undefined
  function load() {
    cached ??= importModule().catch((error) => {
      cached = undefined
      throw error
    })
    return cached
  }

  function useTriggerEvents() {
    let timer: ReturnType<typeof setTimeout> | undefined
    function cancel() {
      clearTimeout(timer)
    }
    function preload() {
      cancel()
      // A speculative failure stays silent. An explicit open can retry immediately.
      if (!cached && canPreload()) void load().catch(() => {})
    }
    onScopeDispose(cancel)
    return {
      pointerenter(event: PointerEvent) {
        if (cached || event.pointerType !== 'mouse' || event.buttons || !canPreload()) return
        cancel()
        timer = setTimeout(preload, 120)
      },
      pointerleave: cancel,
      pointercancel: cancel,
      pointerdown: cancel,
      focus(event: FocusEvent) {
        if ((event.currentTarget as Element).matches(':focus-visible')) preload()
      },
    }
  }

  return { load, useTriggerEvents }
}

export const diaryModule = createDialogModule(
  () => import('@/components/calendar/DiaryNotebook.vue'),
)
export const communityModule = createDialogModule(
  () => import('@/components/blog/CommunityPanel.vue'),
)
