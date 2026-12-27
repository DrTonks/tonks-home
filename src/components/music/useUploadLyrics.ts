import { computed, ref, shallowRef } from 'vue'
import { isDuetArtist, parseDuetLrc } from '@/lib/duet'

export function useUploadLyrics() {
  const uploadLyrics = shallowRef<File | null>(null)
  const readingLyrics = ref(false)
  const duet = shallowRef<{ artist: string; ai: boolean; harmony: boolean }>()
  const notice = ref('')

  // Metadata supplies defaults only. A manual edit survives replacing the LRC.
  const manualArtist = ref<string>()
  const manualAi = ref<boolean>()
  const uploadArtist = computed({
    get: () => manualArtist.value ?? duet.value?.artist ?? '',
    set: (value: string) => { manualArtist.value = value },
  })
  const isAiCover = computed({
    get: () => manualAi.value ?? duet.value?.ai ?? false,
    set: (value: boolean) => { manualAi.value = value },
  })
  const lyricsHint = computed(() => {
    if (!duet.value) return notice.value
    if (!isDuetArtist(uploadArtist.value)) {
      const parts = duet.value.harmony ? '三人分词' : '双人分词'
      return `要启用${parts}，请用逗号分隔七草日花和另一位歌手。`
    }
    return duet.value.harmony
      ? '已识别三人分词，七草日花和普瑞赛斯主唱，U 酱唱和声。'
      : '已识别双人分词，七草日花和普瑞赛斯会分别演唱。'
  })

  async function setLyrics(file: File | null) {
    uploadLyrics.value = file
    duet.value = undefined
    notice.value = ''
    readingLyrics.value = !!file
    if (!file) return
    if (/\.srt$/i.test(file.name)) {
      notice.value = '按起止时间同步并过滤署名。连续字幕中的异常长句会提前收起。'
      readingLyrics.value = false
      return
    }
    try {
      // Only the bounded duet header and its adjacent tags are needed.
      const bytes = new Uint8Array(await file.slice(0, 2).arrayBuffer())
      const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null
      const head = utf16
        ? new TextDecoder(utf16).decode(await file.slice(0, 1032 * 1024).arrayBuffer())
        : await file.slice(0, 516 * 1024).text()
      if (uploadLyrics.value !== file || !head.startsWith('[tonks-duet-v1:')) return
      const parts = parseDuetLrc(head)
      if (!parts) {
        notice.value = '合唱分词数据无效，将按普通歌词播放。'
        return
      }
      const artist = /^\[ar:([^\]\r\n]+)\][ \t]*$/im.exec(head)?.[1].trim() ?? ''
      duet.value = {
        artist: isDuetArtist(artist) ? artist : '',
        harmony: !!parts.harmony,
        ai: /^\[tonks-ai:1\][ \t]*$/m.test(head),
      }
    } catch {
      if (uploadLyrics.value === file) notice.value = '无法预读歌词，请检查文件。'
    } finally {
      if (uploadLyrics.value === file) readingLyrics.value = false
    }
  }

  function resetLyrics() {
    void setLyrics(null)
    manualArtist.value = undefined
    manualAi.value = undefined
  }

  return { uploadLyrics, uploadArtist, isAiCover, lyricsHint, readingLyrics, setLyrics, resetLyrics }
}
