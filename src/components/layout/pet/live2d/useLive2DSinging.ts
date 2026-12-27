/**
 * Live2D 桌宠唱歌状态机 — 独立体系。
 *
 * 唱歌模式：
 *  - 自动显示 2mic 道具
 *  - ParamMouthOpenY 按播放时钟采样离线口型轨
 *  - 闭眼/睁眼随机切换（沉浸感）
 *  - 音符粒子 + LRC 歌词气泡
 *  - 头部摇晃
 */
import { ref, watch, onScopeDispose, type Ref } from 'vue'
import { requestMouthTrack, sampleMouth } from '@/lib/lip-sync'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { getLyrics, type MusicFile } from '@/api/music'
import { parseLRC, currentLyric, type LyricLine } from '@/lib/lrc'
import { useResidentSinging } from '../useResidentSinging'
import type { SpeechBubbleApi } from '../useSpeechBubble'

const HEAD_SWAY_SPEED = 0.002

export function useLive2DSinging(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modelRef: Ref<any>,
  bubble: SpeechBubbleApi,
  singingChecked: Ref<boolean>,
  onSingingEnter: () => void,
  onSingingExit: () => void,
  onSpawnNotes?: (count: number) => void,
) {
  const store = useMusicStore()
  const { audioEl, hasSignal } = useAudioAnalyzer()
  const isSinging = ref(false)

  let eyeOpen = 1
  let eyeOpenTarget = 1
  let eyeSwitchTimer: ReturnType<typeof setInterval> | null = null
  let headPhase = 0
  let frames: Uint8Array | undefined
  let cancelTrack: (() => void) | undefined
  let unbindMouth: (() => void) | undefined
  let trackGeneration = 0
  let loadedVersion: string | null = null
  let loadedWithLyrics = false
  let harmonizing = false
  let ticking = false
  let hasLyric = false
  let singingRafId: number | null = null
  let noteSpawnTimer: ReturnType<typeof setTimeout> | null = null
  let lastTickTime = 0

  const canSing = useResidentSinging(
    hasSignal, startSinging,
    () => { if (ticking) stopSinging() },
    () => !!modelRef.value, onSpawnNotes, 'live2d',
  )

  // LRC 歌词
  let lyrics: LyricLine[] = []
  let hasCutoffs = false
  let loadedFor = ''
  let lastKey = ''
  let introTimer: ReturnType<typeof setTimeout> | null = null
  const INTRO_MS = 3000

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function setParam(model: any, id: string, v: number) {
    try {
      const core = model.internalModel?.coreModel as Record<string, unknown> | null
      const fn = core?.setParameterValueById as
        ((id: string, value: number, weight?: number) => void) | undefined
      fn?.call(core, id, v, 1)
    } catch { /* ignore */ }
  }

  // The idle motion can overwrite the mouth. Apply it just before Cubism updates
  // its drawable vertices, at the existing model frame rate.
  function updateMouth() {
    const audio = audioEl.value
    let open = 0
    if (audio && !audio.paused && !audio.seeking && !audio.ended &&
        audio.readyState >= 3 && ticking && !document.hidden) {
      const t = audio.currentTime
      // 明确的主唱休止和短和声都跟随声音时钟，不等下次 timeupdate。
      if (harmonizing || hasCutoffs) updateLRC(t)
      if (frames) {
        if (hasLyric) open = sampleMouth(frames, t)
      } else if (hasLyric && hasSignal.value) {
        open = 0.3 + 0.23 * Math.sin(t * 21) // brief fallback during processing
      }
    }
    setParam(modelRef.value, 'ParamMouthOpenY', open)
  }

  function singingTick() {
    const model = modelRef.value
    if (!model || !ticking) return

    // B15: 使用真实时间步（秒），不再硬编码 0.016
    const now = performance.now()
    const dt = lastTickTime ? Math.min(0.1, (now - lastTickTime) / 1000) : 0.016
    lastTickTime = now

    eyeOpen += (eyeOpenTarget - eyeOpen) * (0.05 * dt / 0.016)
    setParam(model, 'ParamEyeLOpen', eyeOpen)
    setParam(model, 'ParamEyeROpen', eyeOpen)

    headPhase += HEAD_SWAY_SPEED * (dt / 0.016) // B15: 帧率补偿
    setParam(model, 'ParamAngleX', Math.sin(headPhase) * 8)
    setParam(model, 'ParamAngleY', Math.cos(headPhase * 1.3) * 4)

    singingRafId = requestAnimationFrame(singingTick)
  }

  function startEyeSwitch() {
    eyeSwitchTimer = setInterval(() => {
      eyeOpenTarget = Math.random() < 0.35 ? 0.05 : 0.9 + Math.random() * 0.1
    }, 1200 + Math.random() * 2500)
  }

  // ===== LRC =====
  function clearIntro() {
    if (introTimer) { clearTimeout(introTimer); introTimer = null }
  }

  function showIntro() {
    bubble.showNotes()
    lastKey = 'N'
    clearIntro()
    introTimer = setTimeout(() => {
      if (lastKey === 'N') { bubble.hide(); lastKey = '' }
      introTimer = null
    }, INTRO_MS)
  }

  function updateLRC(t: number) {
    if (!ticking) return
    const line = lyrics.length ? currentLyric(lyrics, t) : null
    if (line) {
      const key = 'L' + line.time
      if (key !== lastKey) {
        clearIntro()
        bubble.showLyric(line.texts[0] ?? '', line.texts[1] ?? '')
        if (harmonizing && !document.hidden) onSpawnNotes?.(2)
        lastKey = key
      }
      hasLyric = true
    } else if (lastKey && lastKey !== 'N') {
      bubble.hide()
      lastKey = ''
      hasLyric = false // 间奏 → 闭嘴
    } else {
      hasLyric = false
    }
  }

  function resetTrack() {
    ++trackGeneration
    cancelTrack?.()
    cancelTrack = undefined
    frames = undefined
    lyrics = []
    hasCutoffs = false
    hasLyric = false
    loadedFor = ''
    loadedVersion = null
    loadedWithLyrics = false
    harmonizing = false
  }

  function loadMouth(song: MusicFile) {
    cancelTrack?.()
    // A refreshed listing can replace the track without changing the filename.
    frames = undefined
    loadedVersion = song.lipSyncVersion ?? null
    cancelTrack = requestMouthTrack(song, data => { frames = data })
  }

  async function loadTrack(song: MusicFile | null) {
    resetTrack()
    const generation = trackGeneration
    loadedFor = song?.filename ?? ''
    loadedWithLyrics = !!song?.hasLyrics
    const harmony = store.duet?.harmony
    if (harmony) {
      // 分谱已随两位主唱的歌词加载，混音口型与伴唱无关。
      harmonizing = true
      frames = harmony.mouth
      lyrics = harmony.lines
      updateLRC(store.currentTime)
      return
    }
    if (song?.hasLyrics) {
      loadMouth(song)
      const lines = store.duetFallback ?? parseLRC(await getLyrics(song.filename, undefined, song.lyricsVersion))
      if (generation === trackGeneration && ticking) {
        lyrics = lines
        hasCutoffs = lines.some(line => line.end !== undefined)
        updateLRC(store.currentTime)
      }
    }
  }

  watch(
    [
      () => store.currentSong?.filename ?? '',
      () => !!store.currentSong?.hasLyrics,
      () => store.currentSong?.lipSyncVersion ?? null,
      () => store.duet?.harmony,
      () => store.currentSong?.lyricsVersion,
    ],
    ([fname, withLyrics, version, harmony, lyricsVersion], [, , , , previousLyricsVersion]) => {
      if (!ticking || !canSing.value) return
      if (fname !== loadedFor || withLyrics !== loadedWithLyrics || harmonizing !== !!harmony || lyricsVersion !== previousLyricsVersion) {
        clearIntro()
        bubble.hide()
        lastKey = ''
        void loadTrack(store.currentSong)
      } else if (!harmony && loadedVersion !== version && store.currentSong?.hasLyrics) {
        loadMouth(store.currentSong)
      }
    },
  )
  watch(() => store.currentTime, updateLRC)

  // ===== 唱歌启停 =====
  async function startSinging() {
    // 重入防护：已在唱歌状态则忽略
    if (ticking || !canSing.value) return

    const model = modelRef.value
    if (!model) return

    setParam(model, 'Param', 1)
    singingChecked.value = true
    // 7b 修复：唱歌前清空闲置计时器，防止 cry/sleep 在唱歌期间误触发
    onSingingEnter()
    ticking = true
    isSinging.value = true
    const internal = model.internalModel
    internal.on('beforeModelUpdate', updateMouth)
    unbindMouth = () => internal.off('beforeModelUpdate', updateMouth)
    startEyeSwitch()
    singingTick()
    if (store.harmonySinging) bubble.hide()
    else showIntro()
    if (store.currentSong) void loadTrack(store.currentSong)
    // 和声起句已有音符。空拍时沿用旁听的节奏，不插入新的气泡。
    function scheduleNote() {
      if (!ticking) return
      noteSpawnTimer = setTimeout(() => {
        if (!ticking) return
        if (!document.hidden) {
          if (!harmonizing) onSpawnNotes?.(3)
          else if (!hasLyric && hasSignal.value) onSpawnNotes?.(2)
        }
        scheduleNote()
      }, harmonizing ? 1600 + Math.random() * 900 : 700 + Math.random() * 2000)
    }
    scheduleNote()
  }

  function stopSinging() {
    ticking = false
    unbindMouth?.()
    unbindMouth = undefined
    lastTickTime = 0
    resetTrack()
    if (singingRafId !== null) { cancelAnimationFrame(singingRafId); singingRafId = null }
    if (eyeSwitchTimer) { clearInterval(eyeSwitchTimer); eyeSwitchTimer = null }
    if (noteSpawnTimer) { clearTimeout(noteSpawnTimer); noteSpawnTimer = null }
    const model = modelRef.value
    if (model) {
      setParam(model, 'Param', 0) // 唱歌停止 → 收回麦克风
      setParam(model, 'ParamMouthOpenY', 0)
      setParam(model, 'ParamEyeLOpen', 1)
      setParam(model, 'ParamEyeROpen', 1)
    }
    clearIntro()
    bubble.hide()
    lastKey = ''
    isSinging.value = false
    onSingingExit()
  }

  onScopeDispose(() => {
    ticking = false
    unbindMouth?.()
    resetTrack()
    clearIntro()
    if (singingRafId !== null) { cancelAnimationFrame(singingRafId); singingRafId = null }
    if (eyeSwitchTimer) { clearInterval(eyeSwitchTimer); eyeSwitchTimer = null }
    if (noteSpawnTimer) { clearTimeout(noteSpawnTimer); noteSpawnTimer = null }
  })
  return { canSing, startSinging, stopSinging, isSinging, tryResumeSinging: startSinging }
}
