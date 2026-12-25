import { computed, ref, shallowRef } from 'vue'
import { isAxiosError } from 'axios'
import type { MusicFile } from '@/api/music'
import { isUploadedAiCover } from '@/lib/performances'
import { useMusicStore } from '@/stores/music'

interface VersionChoice {
  id: string
  artist: string
  ai: boolean
  filename?: string
  locked?: boolean
  duplicate?: boolean
}

export function useSongDeletion() {
  const store = useMusicStore()
  const open = ref(false)
  const busy = ref(false)
  const error = ref('')
  const title = ref('')
  const versions = shallowRef<VersionChoice[]>([])
  const choice = ref('')
  const selected = computed(() => versions.value.find(v => !v.locked && v.id === choice.value))
  const multiple = computed(() => versions.value.length > 1)
  let group = ''

  // Snapshot the entire row. The playback switch never decides what gets deleted.
  function request(song: MusicFile) {
    if (busy.value || open.value) return
    group = song.filename
    title.value = song.title
    const takes = store.performancesFor(group)
    const options: VersionChoice[] = [
      {
        id: group, filename: group, artist: song.artist || '未知歌手',
        ai: isUploadedAiCover(song),
        // Shipped mixes share this file's lyrics and cannot be removed by the upload API.
        locked: takes.some(t => !t.upload),
      },
      ...takes.map(t => ({
        id: t.upload?.filename ?? t.id, filename: t.upload?.filename,
        artist: t.artist || '未知歌手', ai: t.isAiCover, locked: !t.upload,
      })),
    ]
    for (const option of options) {
      option.duplicate = options.some(other =>
        other !== option && other.artist.trim().toLowerCase() === option.artist.trim().toLowerCase(),
      )
    }
    versions.value = options
    choice.value = multiple.value ? '' : group
    error.value = ''
    open.value = true
  }

  function cancel() {
    if (!busy.value) open.value = false
  }

  async function confirm() {
    const target = selected.value?.filename
    if (!open.value || busy.value || !target) return
    busy.value = true
    error.value = ''
    try {
      if (multiple.value) await store.remove(target, group)
      else await store.remove(target)
      open.value = false
    } catch (cause) {
      const status = isAxiosError(cause) ? cause.response?.status : undefined
      if (status === 401 || status === 403) error.value = '请重新登录管理员账号。'
      else if (cause instanceof Error && !isAxiosError(cause) && cause.message) error.value = cause.message
      else error.value = '未能确认删除结果，请刷新曲库后重试。'
    } finally {
      busy.value = false
    }
  }

  return { open, busy, error, title, versions, choice, selected, multiple, request, cancel, confirm }
}
