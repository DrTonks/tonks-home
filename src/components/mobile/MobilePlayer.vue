<script setup lang="ts">
import { computed, ref } from 'vue'
import { AudioLines, ListMusic, Pause, Play, RefreshCw, SkipBack, SkipForward, VolumeX } from 'lucide-vue-next'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { formatTime } from '@/lib/utils'
import { isUploadedAiCover } from '@/lib/performances'
import { useMusicStore } from '@/stores/music'
import SingerSwitch from '../music/SingerSwitch.vue'

defineProps<{ muted: boolean }>()
const emit = defineEmits<{ seek: [seconds: number]; unmute: [] }>()
const store = useMusicStore()
const open = ref(false)
const song = computed(() => store.currentSong)
const ai = computed(() => store.currentPerformance?.isAiCover ?? (!!song.value && isUploadedAiCover(song.value)))
const cover = computed(() => store.currentPerformance?.coverUrl ?? (song.value?.hasCover
  ? store.getCoverUrl(song.value.filename) + '?v=' + (song.value.coverVersion || 0) : ''))
const failedCover = ref('')
const progress = computed(() => store.duration ? Math.min(100, 100 * store.currentTime / store.duration) : 0)

function pick(index: number) {
  store.play(index)
  open.value = false
}
function seek(event: Event) {
  emit('seek', (event.target as HTMLInputElement).valueAsNumber)
}
</script>

<template>
  <section class="deck" aria-label="音乐播放器">
    <div class="track">
      <div class="record" :class="{ playing: store.isPlaying }">
        <img v-if="cover && failedCover !== cover" :key="cover" :src="cover" alt="" @error="failedCover = cover" />
        <AudioLines v-else :size="20" />
      </div>
      <div class="title">
        <b>{{ song?.title || (store.loading ? '加载曲库…' : '暂无歌曲') }}</b>
        <span v-if="store.playbackNotice" role="status">{{ store.playbackNotice }}</span>
        <span v-else-if="song"><span>{{ song.artist }}</span><small v-if="ai">AI</small></span>
      </div>
      <template v-if="song">
        <button aria-label="上一首" @click="store.prev"><SkipBack /></button>
        <button class="play" :aria-label="store.isPlaying ? '暂停' : '播放'" @click="store.togglePlay">
          <Pause v-if="store.isPlaying" /><Play v-else />
        </button>
        <button aria-label="下一首" @click="store.next"><SkipForward /></button>
      </template>
      <button v-else-if="!store.loading" class="retry" @click="store.fetchList(false, '曲库暂时不可用，请重试')">
        <RefreshCw :size="15" /> 重试
      </button>
    </div>
    <Dialog v-model:open="open">
      <div class="scrubber">
        <button v-if="muted" aria-label="取消静音" @click="emit('unmute')"><VolumeX :size="17" /></button>
        <span v-else>{{ formatTime(store.currentTime) }}</span>
        <input type="range" min="0" :max="store.duration || 1" step="0.1" :value="store.currentTime"
          :disabled="!store.duration" aria-label="播放进度" :aria-valuetext="formatTime(store.currentTime)"
          :style="{ '--fill': progress + '%' }" @input="seek" />
        <span>{{ formatTime(store.duration) }}</span>
        <DialogTrigger as-child>
          <button aria-label="播放列表" :disabled="!song"><ListMusic :size="19" /></button>
        </DialogTrigger>
      </div>
      <DialogContent class="w-[92vw] max-w-md rounded-3xl p-5 gap-2">
        <DialogTitle>播放列表</DialogTitle>
        <DialogDescription>{{ store.songs.length }} 首歌曲</DialogDescription>
        <ol class="playlist">
          <li v-for="(item,index) in store.songs" :key="item.filename" :class="{ active: store.currentIndex === index }">
            <button type="button" :aria-current="store.currentIndex === index" @click="pick(index)">
              <AudioLines v-if="store.currentIndex === index" :size="16" />
              <span v-else>{{ String(index+1).padStart(2,'0') }}</span>
              <b>{{ item.title }}</b>
              <span v-if="!store.performancesFor(item.filename).length">{{ item.artist }}{{ isUploadedAiCover(item) ? ' · AI' : '' }}</span>
            </button>
            <SingerSwitch v-if="store.performancesFor(item.filename).length" :song="item" />
          </li>
        </ol>
      </DialogContent>
    </Dialog>
  </section>
</template>

<style scoped>
.deck {
  border-radius: 23px; background: var(--glass); border: 1px solid var(--edge);
  backdrop-filter: blur(16px) saturate(114%); box-shadow: 0 9px 30px -12px #1e466a41;
  padding: 17px 12px 5px 15px;
}
.track,.scrubber,button,.title > span { display: flex; align-items: center; }
button { justify-content: center; min-height: 42px; min-width: 38px; }
.track button:not(.retry) svg { fill: currentColor; width: 16px; stroke-width: 1.5; }
button.play { width: 42px; border-radius: 50%; background: var(--play); color: var(--play-ink); box-shadow: 0 4px 14px #10275422; }
.track .play svg { width: 19px; }
.retry { gap: 4px; color: var(--accent); }
.record {
  width: clamp(47px,16.5vw,66px); aspect-ratio: 1; border-radius: 50%;
  display: grid; place-items: center; flex: none; color: var(--accent);
  background: conic-gradient(#0002,#fff3,#0002 30%,#0002 55%,#fff3,#0002 80%),
    repeating-radial-gradient(#10111a 0 2px,#21232b 2px 3px);
  box-shadow: 0 4px 10px #14223144,0 0 0 1px #ffffff30;
}
img { width: 64%; aspect-ratio: 1; object-fit: cover; border-radius: 50%; }
@media (prefers-reduced-motion: no-preference) {
  .record { animation: spin-vinyl 15s linear infinite paused; }
  .record.playing { animation-play-state: running; }
  @keyframes spin-vinyl { to { transform: rotate(360deg); } }
}
.title { flex: 1; min-width: 0; margin: 0 2px 0 10px; }
.title b, .title span span, .playlist button > * { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.title b { font-size: 16px; }
.title > span { margin-top: 4px; gap: 4px; font-size: 12px; color: var(--secondary); }
small { font-size: 10px; padding: 0 3px; border: 1px solid; border-radius: 4px; line-height: 1.28; }
.scrubber { font: 12px/1 system-ui; font-variant-numeric: tabular-nums; color: var(--secondary); gap: 9px; }
.scrubber button { color: var(--ink); }
input {
  flex: 1; min-width: 0; height: 42px; appearance: none; accent-color: var(--play);
  background: linear-gradient(to right,var(--play) var(--fill),var(--stroke) var(--fill)) center/100% 4px no-repeat;
}
input::-webkit-slider-thumb { appearance: none; border-radius: 50%; width: 11px; height: 11px; background: var(--play); }
.playlist { max-height: min(60dvh,540px); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
li { padding-block: 4px; border-bottom: 1px solid hsl(var(--border)); }
li.active { color: hsl(var(--primary)); }
li button { width: 100%; gap: 10px; text-align: left; }
li button b { flex: 1; }
li button span { font-size: 12px; color: hsl(var(--muted-foreground)); max-width: 42%; }
li :deep(.singers) { margin-left: 25px; max-width: calc(100% - 25px); }
li :deep(.singers button) { min-height: 36px; }
@media (max-width: 365px) {
  .deck { padding-inline: 10px; }
  .title { margin-left: 6px; }
  .title b { font-size: 14px; }
  button { min-width: 33px; }
}
</style>
