import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import type { CommunityComment } from '@/api/community'
import { useCommunityRooms } from './useCommunityRooms'

const admin = reactive({ secret: '' })
const about = vi.fn<() => Promise<CommunityComment[]>>()
vi.mock('@/stores/admin', () => ({ useAdminStore: () => admin }))
vi.mock('@/api/community', () => ({
  getCommunityComments: (page: string) => page === 'about' ? about() : Promise.resolve([comment(8, 'friends')]),
  getFeedbackTopics: async () => ({ topics: [{ id: 1 }], messages: [{ id: 2 }] }),
}))

function comment(id: number, page: 'friends' | 'about' = 'about'): CommunityComment {
  return { id, page, content: '文本' } as CommunityComment
}

const opened = ref(true)
let scope = effectScope()
function start() {
  return scope.run(() => useCommunityRooms(() => opened.value))!
}
beforeEach(() => {
  scope = effectScope()
  opened.value = true
  admin.secret = ''
  about.mockReset().mockResolvedValue([comment(1)])
})
afterEach(() => scope.stop())

it.each([true, false])('preserves a message arriving during a read exactly once (already on server %s)', async present => {
  let finish!: (rows: CommunityComment[]) => void
  about.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const rooms = start()
  const accept = rooms.beginSubmission()
  expect(accept(comment(2))).toBe(true)
  finish(present ? [comment(1), comment(2)] : [comment(1)])
  await nextTick()
  expect(rooms.comments.value.map(item => item.id).sort()).toEqual([1, 2, 8])
  // Future snapshots can still remove a moderated comment.
  await rooms.reload()
  expect(rooms.comments.value.map(item => item.id).sort()).toEqual([1, 8])
})

it('does not duplicate a published comment a refresh already returned', async () => {
  const rooms = start()
  const accept = rooms.beginSubmission()
  await rooms.reload()
  expect(accept(comment(1))).toBe(true)
  expect(rooms.comments.value.filter(item => item.id === 1)).toHaveLength(1)
})

it('invalidates a delayed send across credential changes and rapid reopen', async () => {
  const rooms = start()
  const guest = rooms.beginSubmission()
  admin.secret = 'test'
  await nextTick()
  expect(guest(comment(3))).toBe(false)
  const old = rooms.beginSubmission()
  opened.value = false
  await nextTick()
  opened.value = true
  await nextTick()
  await nextTick()
  rooms.releaseClosed()
  expect(old(comment(3))).toBe(false)
  expect(rooms.comments.value.map(item => item.id).sort()).toEqual([1, 8])
})

it('keeps rows during exit only and ignores a stalled read on close', async () => {
  let finish!: (rows: CommunityComment[]) => void
  about.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const rooms = start()
  await nextTick()
  opened.value = false
  await nextTick()
  expect(rooms.comments.value).toHaveLength(1)
  expect(rooms.feedbackTopics.value).toHaveLength(1)
  rooms.releaseClosed()
  finish([comment(1)])
  await nextTick()
  expect(rooms.comments.value).toEqual([])
  expect(rooms.feedbackTopics.value).toEqual([])
  expect(rooms.feedbackRoomMessages.value).toEqual([])
})
