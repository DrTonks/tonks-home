import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { spokenMotion, type BodySample } from '../welcome/bodyMotion'
import { voiceBeats, type VoiceBeat } from './nichikaActing'
import { dailyVoice } from './dailyVoicePreference'
import recordings from '@/assets/nichika-voice/lines.json'
import type { SpeechBubbleApi } from './useSpeechBubble'

const files: Record<string, string> = import.meta.env.NICHIKA_CLIPS
const clips = new Map(recordings.map(row => [row.text, {
  ...row, url: import.meta.env.DEV ? '/src/assets/nichika-voice/' + row.id + '.mp3' : files[row.id],
}]))

export function recordingId(text: string) { return clips.get(text)?.id }
export function hasRecording(text: string) { return !!clips.get(text)?.url }

const observationMs = 2000

export function useNichikaVoice(bubble: SpeechBubbleApi, blocked: () => boolean,
  question: () => string = () => '') {
  const playing = ref(false)
  const loading = ref(false)
  const replay = ref(false)
  const beat = shallowRef<VoiceBeat>()
  const denied = ref(false)
  const failed = ref(false)
  const clip = computed(() => clips.get(question() ||
    (bubble.visible.value && bubble.mode.value === 'typing' ? bubble.text.value : '')))
  const available = computed(() => !!clip.value?.url && !blocked())
  let audio: HTMLAudioElement | undefined
  let timer = 0
  let version = 0
  let nextPlay = 0

  function stop() {
    version++
    clearTimeout(timer)
    if (audio?.getAttribute('src')) {
      audio.onended = audio.onerror = audio.ontimeupdate = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    beat.value = undefined
    playing.value = loading.value = false
    bubble.holding.value = false
  }

  function finish() {
    stop()
    if (!question()) bubble.keepVisible(observationMs)
  }

  function start(manual: boolean) {
    const take = clip.value
    if (!take?.url || !available.value || document.hidden ||
        (!manual && (!dailyVoice.value || !document.hasFocus() || denied.value))) return stop()
    const token = version
    const player = audio ??= new Audio()
    loading.value = true
    const reject = (error?: { name?: string }) => {
      if (version !== token) return
      denied.value = error?.name === 'NotAllowedError'
      failed.value = !denied.value
      finish()
    }
    const beats = voiceBeats[take.id]
    // Follow the audio clock through buffering. No extra animation loop.
    function sync() {
      if (version !== token || !beats) return
      const ms = player.currentTime * 1000
      let index = 0
      while (beats[index + 1] && beats[index + 1]!.ms <= ms) index++
      beat.value = beats[index]
    }
    player.onended = finish
    player.onerror = () => reject()
    player.ontimeupdate = sync
    const hour = new Date().getHours()
    player.volume = !manual && (hour >= 23 || hour < 6) ? .48 : .72
    player.src = take.url
    timer = window.setTimeout(reject, manual ? 6000 : 1800)
    void player.play().then(() => {
      if (version !== token) return
      clearTimeout(timer)
      timer = window.setTimeout(finish, take.ms + 1700)
      loading.value = false
      playing.value = replay.value = true
      denied.value = false
      sync()
      nextPlay = performance.now() + take.ms + 3500
    }).catch(reject)
  }

  function play(manual = false) {
    const take = clip.value
    if (!take?.url || !available.value || document.hidden ||
      (!manual && (!document.hasFocus() || !dailyVoice.value || performance.now() < nextPlay || denied.value))) return
    stop()
    failed.value = false
    bubble.holding.value = true
    beat.value = voiceBeats[take.id]?.[0]
    // A direct click always takes priority, including during the lead-in.
    if (manual) start(true)
    else timer = window.setTimeout(() => start(false), observationMs)
  }

  function sampleSpeech(out: BodySample) {
    const take = clip.value
    if (!take || !playing.value || !audio || audio.paused || audio.ended || audio.seeking ||
        audio.readyState < 3 || document.hidden) return
    spokenMotion(out, take.id, audio.currentTime)
  }

  function mouth() {
    const track = clip.value?.mouth
    if (playing.value && track && audio) {
      return (track.charCodeAt(Math.floor(audio.currentTime * 24)) || 48) - 48
    }
    if (bubble.holding.value) return 0
  }

  watch(clip, take => {
    if (take && !question()) bubble.extendReading(observationMs)
  }, { flush: 'sync' })
  watch([blocked, question, bubble.revision, bubble.visible, bubble.mode, dailyVoice], () => {
    failed.value = replay.value = false
    stop()
  }, { flush: 'sync' })
  watch(bubble.holding, (holding, _, cleanup) => {
    if (!holding) return
    const focus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches('input,textarea,[contenteditable]')) stop()
    }
    document.addEventListener('focusin', focus)
    cleanup(() => document.removeEventListener('focusin', focus))
  })
  onScopeDispose(stop)

  const label = computed(() => playing.value ? '停止播放' : loading.value ? '取消加载' :
    denied.value ? '浏览器已拦截，点击播放' : failed.value ? '播放失败，点击重试' :
    replay.value ? '重播这句 AI 语音' : '播放这句 AI 语音')
  return { playing, loading, replay, available, label, denied, failed, beat, play, mouth, stop, sampleSpeech,
    toggle: () => { if (playing.value || loading.value) finish(); else play(true) },
  }
}
