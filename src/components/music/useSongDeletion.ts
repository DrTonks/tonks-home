import { computed, ref, shallowRef, watch } from 'vue'
import { isAxiosError } from 'axios'
import type { MusicFile } from '@/api/music'
import { isUploadedAiCover } from '@/lib/performances'
import { useMusicStore } from '@/stores/music'

interface VersionChoice {
  filename: string
  artist: string
  ai: boolean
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
  const selected = computed(() => versions.value.find(v => v.filename === choice.value))
  const multiple = computed(() => versions.value.length > 1)
  const replacing = ref(false)
  const audio = shallowRef<File | null>(null)
  const lyrics = shallowRef<File | null>(null)
  let group = ''

  // A file chosen for one singer must never follow the selection to another.
  watch([choice, open], () => {
    audio.value = null
    lyrics.value = null
    error.value = ''
  }, { flush: 'sync' })
  watch([audio, lyrics], () => { error.value = '' }, { flush: 'sync' })

  const fileError = computed(() => {
    if (!replacing.value) return ''
    if (audio.value && (!audio.value.size || !/\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(audio.value.name))) {
      return '请选择非空的 MP3、WAV、OGG、FLAC、M4A 或 AAC 文件。'
    }
    const lrc = lyrics.value
    if (lrc && (!lrc.size || lrc.size > 2 * 1024 * 1024 || !/\.(lrc|srt)$/i.test(lrc.name))) {
      return '请选择非空且不超过 2 MB 的 LRC 或 SRT 文件。'
    }
    return ''
  })
  const canConfirm = computed(() =>
    open.value && !busy.value && !!selected.value && (!replacing.value || (!!audio.value && !fileError.value)),
  )

  // Snapshot the group. Playing a different singer never retargets this action.
  function request(song: MusicFile, action: 'delete' | 'replace' = 'delete') {
    if (busy.value || open.value) return
    group = song.filename
    title.value = song.title
    replacing.value = action === 'replace'
    const options: VersionChoice[] = [
      { filename: group, artist: song.artist || '未知歌手', ai: isUploadedAiCover(song) },
      ...store.performancesFor(group).map(t => ({
        filename: t.upload.filename, artist: t.artist || '未知歌手', ai: t.isAiCover,
      })),
    ]
    for (const option of options) {
      option.duplicate = options.some(other =>
        other !== option && other.artist.trim().toLowerCase() === option.artist.trim().toLowerCase(),
      )
    }
    versions.value = options
    choice.value = multiple.value ? '' : group
    open.value = true
  }

  function cancel() {
    if (!busy.value) open.value = false
  }

  async function confirm() {
    const target = selected.value?.filename
    if (!canConfirm.value || !target) return
    busy.value = true
    error.value = ''
    try {
      if (replacing.value) {
        if (!audio.value) return
        await store.replaceAudio(target, group, audio.value, lyrics.value)
      } else if (multiple.value) await store.remove(target, group)
      else await store.remove(target)
      open.value = false
    } catch (cause) {
      if (!open.value) return
      const status = isAxiosError(cause) ? cause.response?.status : undefined
      if (status === 401 || status === 403) error.value = '请重新登录管理员账号。'
      else if (cause instanceof Error && !isAxiosError(cause) && cause.message) error.value = cause.message
      else error.value = replacing.value
        ? '未能确认替换结果，请刷新曲库后重试。'
        : '未能确认删除结果，请刷新曲库后重试。'
    } finally {
      busy.value = false
    }
  }

  return {
    open, busy, error, title, versions, choice, selected, multiple,
    replacing, audio, lyrics, fileError, canConfirm, request, cancel, confirm,
  }
}
