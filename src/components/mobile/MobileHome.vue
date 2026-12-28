<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { BookOpen, ChevronRight, Github, MessageCircle, NotebookPen, TvMinimalPlay } from 'lucide-vue-next'
import { getBlogPosts, type BlogPostsResponse } from '@/api/blog'
import { AdminAuth } from '@/components/auth'
import ThemeToggle from '@/components/layout/ThemeToggle.vue'
import { DialogTrigger } from '@/components/ui/dialog'
import { communityModule, diaryModule } from '@/lib/dialogPreload'
import { useDeviceSummary } from '@/composables/useDeviceSummary'
import profile from '@/config/public-profile.json'
import { PHONE_WALLPAPER, preloadWallpaper, vWallpaper, wallpaper } from '@/config/wallpaper'
import { useThemeStore } from '@/stores/theme'
import { useMusicStore } from '@/stores/music'
import SagittariusSky from './SagittariusSky.vue'

const MobileLyrics = defineAsyncComponent(() => import('./MobileLyrics.vue'))
const music = useMusicStore()

const emit = defineEmits<{ communityOpen: [] }>()
defineProps<{ communityOpen: boolean }>()
const diaryEvents = diaryModule.useTriggerEvents()
const communityEvents = communityModule.useTriggerEvents()
const theme = useThemeStore()
const { currentState, relativeTime, absoluteTime, refresh, isRefreshing } = useDeviceSummary()
const today = ref(new Date())
const tabs = ['文章', '项目', '时光机']
const tab = ref(0)
const feed = shallowRef<BlogPostsResponse>()
const loading = ref(true)

watch(() => theme.isDark, dark => {
  if (!dark) void preloadWallpaper(PHONE_WALLPAPER)
}, { immediate: true })

function updateDay() { today.value = new Date() }
let clock: ReturnType<typeof setInterval>
onMounted(async () => {
  clock = setInterval(updateDay, 60_000)
  document.addEventListener('visibilitychange', updateDay)
  try {
    const result = await getBlogPosts(1)
    if (result.success) feed.value = result
  } catch { /* Keep the three section links available offline. */ }
  finally { loading.value = false }
})
onBeforeUnmount(() => {
  clearInterval(clock)
  document.removeEventListener('visibilitychange', updateDay)
})

const update = computed(() => {
  const post = feed.value?.posts?.[0]
  const project = feed.value?.featuredProject
  const event = feed.value?.featuredTimeline
  const fallback = profile.links[tab.value]!
  if (tab.value === 0 && post) {
    return { title: post.title, href: post.link, date: post.date, detail: post.category }
  }
  if (tab.value === 1 && project) {
    return { title: project.title, href: fallback.url, date: project.startDate, detail: project.category || project.techStack?.[0] }
  }
  if (tab.value === 2 && event) {
    return { title: event.title, href: fallback.url, date: event.startDate, detail: event.location || event.organization }
  }
  return { title: fallback.title, href: fallback.url, date: '', detail: fallback.description }
})
const updateDate = computed(() => {
  const match = update.value.date?.match(/^\d{4}-(\d{2})-(\d{2})/)
  return match ? Number(match[1]) + ' 月 ' + Number(match[2]) + ' 日' : update.value.date
})
</script>

<template>
  <section class="mobile-home" :class="{ night: theme.isDark }" aria-label="个人主页">
    <div v-if="!theme.isDark" v-wallpaper="wallpaper(PHONE_WALLPAPER)" class="sea" aria-hidden="true" />
    <header>
      <img src="/assets/avatar.jpg" class="portrait" alt="" width="60" height="60" />
      <div class="brand">
        <h1 class="font-script">{{ profile.name }}</h1>
        <p>{{ profile.tagline }}</p>
      </div>
      <AdminAuth inline />
      <ThemeToggle />
    </header>
    <section class="glass bulletin" aria-label="站长动态">
      <div class="top">
        <button type="button" class="state" :aria-busy="isRefreshing" aria-label="刷新设备状态" @click="refresh">
          <span class="muted"><i :style="{ background: currentState.key === 'awake' ? '#19ad83' : currentState.color }" />
            在干什么？<time v-if="relativeTime" :title="absoluteTime"> · {{ relativeTime }}</time>
          </span>
          <strong>{{ currentState.appName }}</strong>
          <span class="muted description">{{ currentState.desc }}</span>
        </button>
        <DialogTrigger as-child>
          <button v-on="diaryEvents" class="book" aria-label="打开日记">
            <b>{{ today.getMonth()+1 }} 月 {{ today.getDate() }} 日</b>
            <span><BookOpen :size="14" />看日记</span>
          </button>
        </DialogTrigger>
      </div>
      <div class="sections">
        <button v-for="(name, i) in tabs" :key="name" :aria-pressed="tab === i" @click="tab = i">{{ name }}</button>
        <button v-on="communityEvents" class="comments" aria-haspopup="dialog" :aria-expanded="communityOpen" @click="emit('communityOpen')"><MessageCircle :size="15" />评论</button>
      </div>
      <a :href="update.href" class="headline" :aria-busy="loading">
        <b>{{ loading ? '正在获取动态…' : update.title }}</b>
        <span class="muted">{{ [updateDate, update.detail].filter(Boolean).join('　·　') }}</span>
        <ChevronRight :size="16" />
      </a>
    </section>
    <div class="sky-space">
      <SagittariusSky v-if="theme.isDark" />
      <MobileLyrics v-if="music.currentSong?.hasLyrics && (music.isPlaying || music.duration > 0)"
        :key="music.currentSong.filename + ':' + (music.currentSong.lyricsVersion ?? '')"
        :filename="music.currentSong.filename" :version="music.currentSong.lyricsVersion" />
    </div>
    <slot />
    <nav class="glass links" aria-label="站外链接">
      <a href="https://blog.tonks.top/"><NotebookPen :size="16" />博客</a>
      <a href="https://space.bilibili.com/519765623"><TvMinimalPlay :size="16" />B 站</a>
      <a href="https://github.com/DrTonks"><Github :size="16" />GitHub</a>
    </nav>
  </section>
</template>

<style scoped>
.mobile-home {
  --ink: #193550;
  --secondary: #45617a;
  --accent: #0967a9;
  --play: #227bbc;
  --play-ink: white;
  --stroke: #3c76972b;
  --glass: #fbfdffdf;
  --edge: #fff9;
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  min-height: 100dvh;
  padding: calc(env(safe-area-inset-top) + clamp(18px, 3.5dvh, 38px)) max(4.7vw, (100% - 490px)/2)
           calc(env(safe-area-inset-bottom) + 37px);
  color: var(--ink);
  background: linear-gradient(150deg,#afcee3,#f3f2f7 46%,#a7d5e5);
  font-size: 14px;
}
.night {
  --ink: #f4f7ff;
  --secondary: #bbccdf;
  --accent: #ffd590;
  --play: var(--accent);
  --play-ink: #3a2913;
  --stroke: #c6dfff30;
  --glass: linear-gradient(135deg,#283d59d9,#16253bdd);
  --edge: #d9efff2e;
  background: radial-gradient(ellipse 60% 30% at 60% 52%,#3865a158,transparent),
    radial-gradient(ellipse 80% 35% at 8% 67%,#925a9045,transparent),
    linear-gradient(165deg,#080f23,#17294a 42%,#0b1833 73%,#020919);
}
.sea, .sea::after { position: absolute; inset: 0; z-index: -1; pointer-events: none; }
.sea :deep(img) { object-position: 55% 50%; }
.sea::after { content: ''; z-index: 0; background: linear-gradient(#dbefff56,transparent 45%,transparent 73%,#d6edff3b); }
header, .top, .sections, .links, .book span, .comments, .links a { display: flex; align-items: center; }
header { gap: 10px; padding-inline: 3px; margin-bottom: clamp(14px, 2.8dvh, 26px); }
.portrait { width: clamp(46px,15.5vw,64px); border-radius: 50%; box-shadow: 0 4px 16px #253e6633,0 0 0 3px #ffffffc7; }
.night .portrait { box-shadow: 0 0 0 2px #ffcf83c9,0 0 25px #ffb35240; }
.brand { flex: 1; min-width: 0; }
.brand h1 { font-size: clamp(31px,9.5vw,38px); font-weight: 600; line-height: 1; letter-spacing: -1px; }
.brand p { margin-top: 5px; font-size: clamp(11px,3.1vw,13px); }
header :deep(.theme-toggle), header :deep(button) {
  position: static; width: 39px; height: 39px; box-shadow: none; color: var(--ink);
  background: #ffffff55; border: 1px solid var(--edge);
}
.night header :deep(button) { background: #fff1; }
header :deep(button svg) { color: inherit; }
.night header :deep(.theme-toggle) { color: var(--accent); }
.glass { background: var(--glass); border: 1px solid var(--edge); border-radius: 23px;
  backdrop-filter: blur(16px) saturate(114%); box-shadow: 0 9px 30px -12px #1e466a41; }
.bulletin { padding: 14px clamp(13px,4.2vw,19px) 15px; }
.top { gap: 13px; padding-bottom: 13px; border-bottom: 1px solid var(--stroke); }
.state { min-width: 0; flex: 1; text-align: left; }
.muted { display: block; color: var(--secondary); font-size: 12px; }
.state strong, .headline b, .muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.state i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin: 0 4px 1px 2px; box-shadow: 0 0 0 3px #18bd931e; }
.state strong { display: block; font-size: 19px; line-height: 1.25; margin-block: 5px; }
.description { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; }
.book { width: clamp(85px,25vw,105px); height: 69px; color: #60472e;
  border-radius: 4px 11px 11px 4px; border-left: 4px solid #deccb2; position: relative; transform: rotate(2deg);
  background: repeating-linear-gradient(transparent 0 19px,#a07e4918 19px 20px),linear-gradient(115deg,#fffdf5,#f6edd9);
  box-shadow: 0 2px #dcc7aa, 0 4px 12px #55341424,inset 2px 0 5px #ebd9bb; }
.night .book { filter: brightness(.92); }
.book::before,.book::after { position: absolute; content: ''; }
.book::before { width: 10px; height: 50px; top: 10px; left: -8px; background: repeating-linear-gradient(#ac967c 0 3px,transparent 3px 11px); }
.book::after { top: -1px; right: 10px; background: #cc6e4d; width: 8px; height: 13px; clip-path: polygon(0 0,100% 0,100% 100%,50% 74%,0 100%); }
.book span { gap: 4px; font-size: 12px; margin-top: 4px; justify-content: center; }
.sections { gap: clamp(10px,4.6vw,22px); }
.sections button { height: 43px; position: relative; color: var(--secondary); }
.sections button[aria-pressed=true], .sections .comments { color: var(--accent); font-weight: bold; }
.sections button[aria-pressed=true]::after { content: ''; position: absolute; bottom: 3px; height: 2px; border-radius: 3px;
  left: 24%; right: 24%; background: currentColor; }
.comments { margin-left: auto; gap: 5px; }
.headline, .links a { color: var(--ink); }
.headline { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 4px; }
.headline b { font-size: 16px; }
.headline .muted { min-height: 18px; }
.headline svg { grid-column: 2; grid-row: 1/3; color: var(--secondary); }
.sky-space { flex: 1; position: relative; min-height: clamp(74px,18dvh,170px); }
.sky-space:has(.floating-lyrics:not(.lyrics-leave-active)) :deep(svg) { opacity: .26; }
@media (prefers-reduced-motion: no-preference) {
  .sky-space :deep(svg) { transition: opacity .55s; }
}
.links { margin-top: 12px; }
.links a { flex: 1; min-height: 44px; justify-content: center; gap: 7px; font-weight: 600; position: relative; }
.links a + a::before { content: ''; position: absolute; left: 0; height: 14px; width: 1px; background: var(--stroke); }
@media (max-width: 355px) {
  header { gap: 6px; }
  .top { gap: 9px; }
  .description { font-size: 11px; }
}
@media (min-width: 650px) and (orientation: landscape) {
  .mobile-home {
    display: grid;
    grid-template-columns: minmax(0,1fr) minmax(0,1fr);
    grid-template-rows: auto 1fr auto auto;
    padding: max(13px, env(safe-area-inset-top)) max(4vw,env(safe-area-inset-right))
      calc(34px + env(safe-area-inset-bottom)) max(4vw,env(safe-area-inset-left));
    column-gap: 4vw;
  }
  header { grid-column: 1; margin-bottom: 12px; }
  .bulletin { grid-column: 1; grid-row: 2/5; align-self: end; }
  .sky-space { grid-column: 2; grid-row: 1/3; min-height: 95px; }
  .links { grid-column: 2; }
}
</style>
