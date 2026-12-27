<script setup lang="ts">
import { ref, watch } from 'vue'
import { ImagePlus, Upload } from 'lucide-vue-next'
import { useMusicStore } from '@/stores/music'
import { useUploadLyrics } from './useUploadLyrics'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

const open = defineModel<boolean>('open')
const emit = defineEmits<{ newSong: [filename: string] }>()

const store = useMusicStore()

const uploadTitle = ref('')
const versionOf = ref('')
const uploadError = ref('')
const {
  uploadLyrics, uploadArtist, isAiCover, lyricsHint, readingLyrics, setLyrics, resetLyrics,
} = useUploadLyrics()
const uploadFile = ref<File | null>(null)
const uploadCover = ref<File | null>(null)
const coverError = ref('')
const isUploading = ref(false)

watch(open, (val) => {
  if (!val) {
    versionOf.value = ''
    uploadError.value = ''
    resetLyrics()
    uploadTitle.value = ''
    uploadFile.value = null
    uploadCover.value = null
    coverError.value = ''
  }
})

function pickFile() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.mp3,.wav,.ogg,.flac,.m4a,.aac'
  input.onchange = () => {
    if (input.files && input.files[0]) {
      uploadFile.value = input.files[0]
      if (!uploadTitle.value) {
        uploadTitle.value = input.files[0].name.replace(/\.[^.]+$/, '')
      }
    }
  }
  input.click()
}

function pickLyrics() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.lrc,.srt,text/plain,application/x-subrip'
  input.onchange = () => {
    if (input.files?.[0]) void setLyrics(input.files[0])
  }
  input.click()
}

function pickCover() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
  input.onchange = () => {
    const file = input.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      uploadCover.value = null
      coverError.value = '封面图片不能超过 5MB'
      return
    }
    coverError.value = ''
    uploadCover.value = file
  }
  input.click()
}

async function doUpload() {
  if (!uploadFile.value || readingLyrics.value || coverError.value || isUploading.value) return
  uploadError.value = ''
  const parent = store.songs.find(s => s.filename === versionOf.value)
  if (parent) {
    const singers = [parent.artist, ...store.performancesFor(parent.filename).map(t => t.artist)]
    if (singers.some(name => name.trim().toLowerCase() === uploadArtist.value.trim().toLowerCase())) {
      uploadError.value = '这首歌已有该歌手的版本，请填写不同的歌手名。'
      return
    }
  }
  isUploading.value = true
  try {
    const result = await store.upload(
      uploadFile.value,
      uploadTitle.value,
      uploadArtist.value,
      uploadLyrics.value,
      uploadCover.value,
      isAiCover.value,
      versionOf.value,
    )
    if (result.success) {
      if (result.file?.filename && !result.file.versionOf && !parent) emit('newSong', result.file.filename)
      open.value = false
    } else if (result.code === 'invalid lyrics') {
      uploadError.value = '请检查歌词格式和起止时间，使用 2 MB 以内的 UTF-8 或带 BOM 的 UTF-16 文件，并至少保留一句歌词。'
    } else uploadError.value = '上传失败，请检查歌曲和歌手是否重复。'
  } catch {
    uploadError.value = '上传失败，请检查歌曲和登录状态后重试。'
  } finally {
    isUploading.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-w-md max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>上传音乐</DialogTitle>
        <DialogDescription>
          支持 mp3 / wav / ogg / flac / m4a / aac 格式
        </DialogDescription>
      </DialogHeader>
      <div class="space-y-3 py-2">
        <button
          class="w-full border-2 border-dashed border-border rounded-lg p-6 text-center hover:border-primary/50 hover:bg-primary/5 transition-colors"
          @click="pickFile"
        >
          <Upload class="h-6 w-6 mx-auto mb-2 text-muted-foreground" />
          <p class="text-sm text-foreground truncate">
            {{ uploadFile ? uploadFile.name : '点击选择文件' }}
          </p>
        </button>
        <label v-if="store.songs.length" class="block space-y-1.5 text-xs text-muted-foreground">
          <span>上传方式</span>
          <select v-model="versionOf" class="block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
            <option value="">新增歌曲</option>
            <optgroup label="为已有歌曲添加版本">
              <option v-for="s in store.songs" :key="s.filename" :value="s.filename">{{ s.title }} · {{ s.artist }}</option>
            </optgroup>
          </select>
          <span v-if="versionOf" class="block">切换歌手会沿用播放进度。请上传时间对齐的音频和对应歌词。</span>
        </label>
        <div v-if="!versionOf" class="space-y-1.5">
          <label class="text-xs text-muted-foreground">标题</label>
          <input
            v-model="uploadTitle"
            type="text"
            class="w-full px-3 py-2 text-sm bg-background/60 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
            placeholder="歌曲标题"
          />
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <label for="upload-artist" class="text-xs text-muted-foreground">艺术家</label>
            <label class="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground">
              <input v-model="isAiCover" type="checkbox" class="size-4 cursor-pointer accent-primary" />
              AI 翻唱
            </label>
          </div>
          <input
            id="upload-artist"
            v-model="uploadArtist"
            type="text"
            class="w-full px-3 py-2 text-sm bg-background/60 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
            placeholder="歌手 / 艺术家"
          />
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs text-muted-foreground">
            <span>歌词（可选 · LRC / SRT）</span>
            <button v-if="uploadLyrics" type="button" class="hover:text-foreground" @click="setLyrics(null)">移除歌词</button>
          </div>
          <button
            class="w-full px-3 py-2 text-sm text-left bg-background/60 border border-border rounded-md hover:border-primary/50 transition-colors truncate"
            @click="pickLyrics"
          >
            <span :class="uploadLyrics ? 'text-foreground' : 'text-muted-foreground'">
              {{ uploadLyrics ? uploadLyrics.name : '选择 .lrc 或 .srt（不选则为纯音乐）' }}
            </span>
          </button>
          <p v-if="lyricsHint" role="status" class="text-xs text-muted-foreground">{{ lyricsHint }}</p>
        </div>
        <div class="space-y-1.5">
          <label class="text-xs text-muted-foreground">唱片封面（可选 · 最大 5MB）</label>
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-left text-sm transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            @click="pickCover"
          >
            <ImagePlus class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="truncate" :class="uploadCover ? 'text-foreground' : 'text-muted-foreground'">
              {{ uploadCover ? uploadCover.name : '选择 JPG / PNG / WebP 图片' }}
            </span>
          </button>
          <p v-if="coverError" class="text-xs text-destructive" role="alert">
            {{ coverError }}
            <button type="button" class="underline" @click="coverError = ''">不传封面</button>
          </p>
        </div>
      </div>
      <p v-if="uploadError" role="alert" class="text-sm text-destructive">{{ uploadError }}</p>
      <DialogFooter>
        <DialogClose as-child>
          <Button variant="ghost">取消</Button>
        </DialogClose>
        <Button :disabled="!uploadFile || !!coverError || readingLyrics || isUploading || (!!versionOf && !uploadArtist.trim())" @click="doUpload">
          {{ isUploading ? '上传中…' : '上传' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
