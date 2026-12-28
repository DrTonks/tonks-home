import { reactive, ref, watch } from 'vue'
import {
  getCommunityComments, getFeedbackTopics,
  type CommentPage, type CommunityComment, type FeedbackRoomMessage, type FeedbackTopic,
} from '@/api/community'
import type { CommunityRoomKey } from '@/lib/community'
import { useAdminStore } from '@/stores/admin'

// Start room reads alongside the chat module. Each result is usable immediately.
export function useCommunityRooms(active: () => boolean) {
  const admin = useAdminStore()
  const comments = ref<CommunityComment[]>([])
  const feedbackTopics = ref<FeedbackTopic[]>([])
  const feedbackRoomMessages = ref<FeedbackRoomMessage[]>([])
  const loading = reactive({ about: true, friends: true, feedback: true })
  const refreshing = reactive({ about: false, friends: false, feedback: false })
  const errors = reactive({ about: '', friends: '', feedback: '' })
  let controller: AbortController | undefined
  let session = 0
  const duringRead = new Map<CommentPage, CommunityComment[]>()

  // A POST can outlive the room that started it. Ordinary refreshes keep the
  // session, but closing, leaving chat or changing credentials invalidates it.
  function beginSubmission() {
    const started = session
    const secret = admin.secret
    return (message?: CommunityComment | null) => {
      if (!active() || started !== session || admin.secret !== secret) return false
      if (message && !comments.value.some(item => item.id === message.id)) {
        comments.value.push(message)
        duringRead.get(message.page)?.push(message)
      }
      return true
    }
  }

  function clearRows() {
    comments.value = []
    feedbackTopics.value = []
    feedbackRoomMessages.value = []
  }

  function releaseClosed() {
    if (!active()) clearRows()
  }

  async function reload() {
    if (!active()) return
    controller?.abort()
    controller = new AbortController()
    const { signal } = controller
    const secret = admin.secret
    async function read(room: CommunityRoomKey) {
      refreshing[room] = !loading[room]
      errors[room] = ''
      try {
        if (room === 'feedback') {
          const feedback = await getFeedbackTopics(secret, signal)
          if (signal.aborted) return
          feedbackTopics.value = feedback.topics
          feedbackRoomMessages.value = feedback.messages
        } else {
          // A slow GET can be an older snapshot than a successful POST.
          const published: CommunityComment[] = []
          duringRead.set(room, published)
          const messages = await getCommunityComments(room, secret, signal)
          if (signal.aborted) return
          const extras = published.filter(sent => !messages.some(item => item.id === sent.id))
          comments.value = [...comments.value.filter(item => item.page !== room), ...messages, ...extras]
        }
      } catch {
        if (!signal.aborted) errors[room] = secret
          ? '读取失败，请确认管理员会话或后端版本'
          : '暂时无法读取，请稍后重试'
      } finally {
        if (!signal.aborted) {
          if (room !== 'feedback') duringRead.delete(room)
          loading[room] = refreshing[room] = false
        }
      }
    }
    await Promise.all([read('about'), read('friends'), read('feedback')])
  }

  watch([active, () => admin.secret], ([visible], [, previousSecret], cleanup) => {
    // Keep the displayed rows during the exit transition, but never across logins.
    session++
    duringRead.clear()
    if (visible || admin.secret !== previousSecret) clearRows()
    if (!visible) return
    loading.about = loading.friends = loading.feedback = true
    void reload()
    cleanup(() => controller?.abort())
  }, { immediate: true })

  return { comments, feedbackTopics, feedbackRoomMessages, loading, refreshing, errors, reload, beginSubmission, releaseClosed }
}
