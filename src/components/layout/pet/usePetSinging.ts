/**
 * 桌宠唱歌状态机 + 音符特效
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { currentLyric } from '@/lib/lrc'
import { sampleMouth } from '@/lib/lip-sync'
import { useMusicStore } from '@/stores/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { useResidentSinging } from './useResidentSinging'
import { type PetState, type Singing, W, FRAMES, NOTE_SYMBOLS } from './state'

const SINGING_TRANSITIONS: Record<Singing, { next: Singing; prob: number }[]> = {
  'singing-1': [{ next: 'singing-2', prob: 0.4 }, { next: 'singing-4', prob: 0.6 }],
  'singing-2': [{ next: 'singing-1', prob: 0.5 }, { next: 'singing-3', prob: 0.5 }],
  'singing-3': [{ next: 'singing-2', prob: 0.4 }, { next: 'singing-4', prob: 0.6 }],
  'singing-4': [{ next: 'singing-3', prob: 0.4 }, { next: 'singing-1', prob: 0.6 }],
}

function pickNextSinging(from: Singing): Singing {
  const r = Math.random()
  let cum = 0
  for (const t of SINGING_TRANSITIONS[from]) {
    cum += t.prob
    if (r < cum) return t.next
  }
  return SINGING_TRANSITIONS[from][0].next
}

export function usePetSinging(state: PetState, onSingingExit: () => void) {
  const store = useMusicStore()
  const { hasSignal } = useAudioAnalyzer()
  const { t, c } = state

  function spawnSingingNotes(count: number) {
    if (document.hidden) return
    const notes = Array.from({ length: count }, () => ({
      id: ++c.singingNoteId,
      x: W * 0.2 + Math.random() * W * 0.7,
      y: -10 + Math.random() * 40,
      symbol: NOTE_SYMBOLS[Math.floor(Math.random() * NOTE_SYMBOLS.length)],
      hue: Math.random() * 360,
      delay: Math.random() * 300,
    }))
    state.tasks.addEffects(state.singingNotes, notes, 2500)
  }

  function scheduleSingingNext() {
    if (t.singingTimer) clearTimeout(t.singingTimer)
    if (c.musicStopped && state.singingState.value === 'singing-1') {
      state.singingState.value = null
      state.showFrame.value = FRAMES.idle
      onSingingExit()
      return
    }
    t.singingTimer = setTimeout(() => {
      if (!state.singingState.value) return
      const next = pickNextSinging(state.singingState.value)
      state.singingState.value = next
      state.showFrame.value = FRAMES[next]
      // The pixel sprites have no separate jaw. Accent the notes using her
      // own vocal envelope, without starting another animation loop.
      const vocal = store.duet?.priestess.mouth
      spawnSingingNotes(vocal ? 1 + Math.round(3 * sampleMouth(vocal, store.currentTime)) : 3)
      if (Math.random() < 0.5) {
        state.action.value = state.seated.value || Math.random() < 0.5 ? 'sway' : 'bounce'
        state.actionProgress.value = 0
        if (t.singingRafId !== null) cancelAnimationFrame(t.singingRafId)
        const dur = 1200
        const tick = () => {
          state.actionProgress.value += 16 / dur
          if (state.actionProgress.value < 1) t.singingRafId = requestAnimationFrame(tick)
          else { state.action.value = 'idle'; state.actionProgress.value = 0; t.singingRafId = null }
        }
        t.singingRafId = requestAnimationFrame(tick)
      }
      scheduleSingingNext()
    }, 700 + Math.random() * 2300)
  }

  function startSinging() {
    if (!canSing.value || state.mood.value === 'threat') return
    c.musicStopped = false
    if (state.singingState.value) return  // 已在唱歌，防并发
    // 清日常计时器 + 关 blink 锁
    if (t.sleepZTrainer) { clearInterval(t.sleepZTrainer); t.sleepZTrainer = null }
    if (t.blinkTimer) { clearTimeout(t.blinkTimer); t.blinkTimer = null }
    if (t.actionTimer) { clearTimeout(t.actionTimer); t.actionTimer = null }
    if (t.actionRafId !== null) { cancelAnimationFrame(t.actionRafId); t.actionRafId = null }
    if (t.idleTimer) { clearTimeout(t.idleTimer); t.idleTimer = null }
    if (t.sleepTimer) { clearTimeout(t.sleepTimer); t.sleepTimer = null }
    if (t.clickTimer) { clearTimeout(t.clickTimer); t.clickTimer = null }
    if (t.trackingEndTimer) { clearTimeout(t.trackingEndTimer); t.trackingEndTimer = null }
    if (t.blinkStepId) { clearTimeout(t.blinkStepId); t.blinkStepId = null }
    if (t.turnOneShot) { window.removeEventListener('mousemove', t.turnOneShot); t.turnOneShot = null }
    t.blinking = false
    state.turnDirection.value = null
    // singingState 必须在 tracking 之前设置，防止 cooling watcher 误记录
    state.mood.value = 'idle'
    state.singingState.value = 'singing-1'
    state.tracking.value = false
    state.showFrame.value = FRAMES.idle
    // 开唱前的等待也走已有计时器，停歌、暴怒、卸载时可同步取消。
    t.singingTimer = setTimeout(beginSinging, 300)
  }

  function beginSinging() {
    if (!state.singingState.value || !store.isPlaying || state.rageActive.value) return
    state.showFrame.value = FRAMES['singing-1']
    spawnSingingNotes(5)
    state.action.value = state.seated.value ? 'sway' : 'bounce'
    state.actionProgress.value = 0
    if (t.singingRafId !== null) cancelAnimationFrame(t.singingRafId)
    ;(function tick() {
      state.actionProgress.value += 16 / 1200
      if (state.actionProgress.value < 1) t.singingRafId = requestAnimationFrame(tick)
      else { state.action.value = 'idle'; state.actionProgress.value = 0; t.singingRafId = null }
    })()
    scheduleSingingNext()
  }

  function clearSongMotion() {
    if (t.singingTimer) clearTimeout(t.singingTimer)
    if (t.singingRafId !== null) cancelAnimationFrame(t.singingRafId)
    t.singingTimer = null
    t.singingRafId = null
    state.action.value = 'idle'
    state.actionProgress.value = 0
  }

  function putAwayMic() {
    clearSongMotion()
    // Keep the session alive. Re-entering startSinging would also restart
    // the lyric request and intro bubble on every instrumental passage.
    state.showFrame.value = FRAMES.idle
  }

  function takeMic() {
    // A pause/resume before the walk's final RAF can already own a new mic timer.
    if (waitingForTurn.value || state.walking.value || t.singingTimer !== null || c.musicStopped || !store.isPlaying ||
        !state.singingState.value || state.rageActive.value) return
    t.singingTimer = setTimeout(() => {
      if (!state.singingState.value || !store.isPlaying || state.rageActive.value) return
      state.singingState.value = 'singing-1'
      state.showFrame.value = FRAMES['singing-1']
      scheduleSingingNext()
    }, 90)
  }

  function handleMusicStop() {
    c.musicStopped = true
    if (!state.singingState.value) return
    clearSongMotion()
    if (state.singingState.value !== 'singing-1') {
      state.singingState.value = 'singing-1'
      state.showFrame.value = FRAMES['singing-1']
    }
    scheduleSingingNext()
  }

  function stopAllSinging() {
    clearSongMotion()
    state.singingState.value = null
    state.singingAngry.value = false
    state.singingNotes.value = []
  }

  function tryResumeSinging() {
    if (store.isPlaying && !state.rageActive.value && state.mood.value !== 'threat') {
      startSinging()
    }
  }

  const canSing = useResidentSinging(
    hasSignal, tryResumeSinging,
    () => { if (!state.rageActive.value) handleMusicStop() },
    () => !state.rageActive.value, spawnSingingNotes,
  )
  // Keep a single singing session across alternating lines. An interlude
  // walk would carry her offstage while the other singer is performing.
  const waitingForTurn = computed(() => !!store.duet && !!state.singingState.value &&
    store.isPlaying && !currentLyric(store.duet.priestess.lines, store.currentTime))
  watch(waitingForTurn, waiting => {
    if (waiting) putAwayMic()
    else takeMic()
  })
  onMounted(() => {
    if (hasSignal.value || store.duet) tryResumeSinging()
  })

  // C3: 组件卸载时清理定时器/RAF，防止 pending timer 泄漏
  onBeforeUnmount(() => {
    if (t.singingTimer) clearTimeout(t.singingTimer)
    if (t.singingRafId !== null) cancelAnimationFrame(t.singingRafId)
  })

  return { putAwayMic, takeMic, spawnSingingNotes, startSinging, stopAllSinging, tryResumeSinging }
}
