import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'
import { voiceBeats } from './nichikaActing'
import questions from '@/data/pet-questions.json'
import dialogue from '@/data/pet-dialogue-nichika.json'
import { dailyVoice } from './dailyVoicePreference'
import { useSpeechBubble } from './useSpeechBubble'
import { hasRecording, useNichikaVoice } from './useNichikaVoice'
import { greetings, returnLine } from './useReturnGreeting'
import recordings from '@/assets/nichika-voice/lines.json'
import lines from '@/data/nichika-lines.json'

vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => ({ isQuestionActive: false }) }))

describe('return greetings', () => {
  it('ignores quick switches and keeps late returns short', () => {
    expect(returnLine(29999, false, 12)).toBeUndefined()
    expect(returnLine(30000, false, 12)).toBe('short')
    expect(returnLine(120000, false, 12)).toBe('new')
    expect(returnLine(600000, false, 12)).toBe('wry')
    expect(returnLine(600000, false, 12, 'wry')).toBe('new')
    expect(returnLine(120000, true, 12)).toBe('resume')
    expect(returnLine(120000, true, 12, 'resume')).toBe('new')
    expect(returnLine(600000, true, 23)).toBe('short')
    expect(returnLine(600000, false, 5)).toBe('short')
  })

  it('covers every fixed daily caption, question, answer and return greeting', () => {
    const captions = [
      ...Object.values(greetings), ...Object.values(lines).flat(),
      ...questions.flatMap(({ personas }) => ['暗', '亮'].map(v =>
        personas.nichika.replace('{{theme_brightness}}', v))),
      ...Object.values(dialogue.mood_replies).flat(), ...Object.values(dialogue.question_replies).flat(),
      ...dialogue.poke.map(p => p.text),
    ]
    for (const text of captions.filter(t => !t.includes('{{'))) expect(hasRecording(text), text).toBe(true)
    expect(hasRecording('最近在东京过得还好吗？')).toBe(false)
    expect(hasRecording('小明，这次我会好好记住的。')).toBe(false)
  })

  it('pairs every MP3 with one caption, a 24 Hz mouth track and ordered face cues', () => {
    const files = import.meta.glob('/src/assets/nichika-voice/*.mp3')
    expect(new Set(recordings.map(r => r.text)).size).toBe(recordings.length)
    expect(Object.keys(voiceBeats).sort()).toEqual(recordings.map(r => r.id).sort())
    expect(Object.keys(files)).toHaveLength(recordings.length)
    for (const line of recordings) {
      expect(files['/src/assets/nichika-voice/' + line.id + '.mp3']).toBeDefined()
      expect(hasRecording(line.text)).toBe(true)
      expect(line.mouth).toMatch(/^[01]+$/)
      expect(Math.abs(line.mouth.length - line.ms * .024)).toBeLessThan(2)
      const beats = voiceBeats[line.id]!
      expect(beats[0]?.ms).toBe(0)
      expect(beats.length).toBeGreaterThanOrEqual(2)
      expect(beats.every((b, i) => b.ms > (beats[i - 1]?.ms ?? -1) && b.ms < line.ms)).toBe(true)
    }
  })
})

describe('Nichika daily speech', () => {
  let scope: EffectScope
  const play = vi.fn<() => Promise<void>>()
  const pause = vi.fn()
  class TestPlayer {
    src = ''
    currentTime = .3
    readyState = 4
    onended?: () => void
    ontimeupdate?: () => void
    getAttribute() { return this.src }
    removeAttribute() { this.src = '' }
    load() {}
    play = play
    pause = pause
  }
  let player: TestPlayer
  beforeEach(() => {
    vi.useFakeTimers()
    scope = effectScope()
    dailyVoice.value = false
    play.mockReset().mockResolvedValue()
    pause.mockReset()
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }))
    vi.stubGlobal('Audio', function () { return player = new TestPlayer() })
  })
  afterEach(() => {
    scope.stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function setup() {
    const b = useSpeechBubble()
    const blocked = ref(false)
    const voice = scope.run(() => useNichikaVoice(b, () => blocked.value))!
    b.say(greetings.short, true, true)
    return { b, voice, blocked }
  }

  it('keeps the body still during the lead-in and uses the actual player clock', async () => {
    dailyVoice.value = true
    const { voice } = setup()
    const sample = () => {
      const out = { side: 0, lift: 0 }
      voice.sampleSpeech(out)
      return out.side
    }
    voice.play()
    await vi.advanceTimersByTimeAsync(1800)
    expect(voice.beat.value).toBeTruthy()
    expect(sample()).toBe(0)
    await vi.advanceTimersByTimeAsync(250)
    player.currentTime = 1.10
    expect(sample()).toBeCloseTo(.38)
    player.readyState = 2
    expect(sample()).toBe(0)
    player.readyState = 4
    voice.stop()
    expect(sample()).toBe(0)
  })

  it('plays a question only on demand and stops it when the visitor answers', async () => {
    dailyVoice.value = true
    const b = useSpeechBubble()
    const question = ref('那个……我该怎么称呼你？')
    const voice = scope.run(() => useNichikaVoice(b, () => false, () => question.value))!
    expect(voice.available.value).toBe(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(play).not.toHaveBeenCalled()
    voice.toggle()
    await vi.advanceTimersByTimeAsync(1)
    expect(voice.beat.value?.face).toBe('shy')
    player.currentTime = 1.8
    player.ontimeupdate?.()
    expect(voice.beat.value?.face).toBe('wait')
    question.value = ''
    expect(pause).toHaveBeenCalledOnce()
    expect(voice.available.value).toBe(false)
    expect(voice.beat.value).toBeUndefined()
    b.say('嗯，平平常常的一天也挺好。', true, true)
    expect(voice.available.value).toBe(true)
    expect(voice.replay.value).toBe(false)
  })

  it('keeps automatic speech opt-in, allows a single click and cancels on music start', async () => {
    const { b, voice, blocked } = setup()
    voice.play()
    expect(play).not.toHaveBeenCalled()
    voice.toggle()
    await vi.advanceTimersByTimeAsync(1)
    expect(voice.playing.value).toBe(true)
    expect(voice.mouth()).toBeTypeOf('number')
    expect(dailyVoice.value).toBe(false)
    blocked.value = true
    expect(pause).toHaveBeenCalledOnce()
    expect(b.holding.value).toBe(false)
    expect(voice.available.value).toBe(false)
    blocked.value = false
    expect(play).toHaveBeenCalledOnce()
  })

  it('keeps the caption on autoplay denial and only retries after a click', async () => {
    dailyVoice.value = true
    const { b, voice } = setup()
    play.mockRejectedValueOnce({ name: 'NotAllowedError' })
    voice.play()
    await vi.advanceTimersByTimeAsync(1999)
    expect(play).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(11)
    expect(b.text.value).toBe(greetings.short)
    expect(voice.denied.value).toBe(true)
    voice.play()
    expect(play).toHaveBeenCalledOnce()
    voice.toggle()
    await vi.advanceTimersByTimeAsync(10)
    expect(voice.denied.value).toBe(false)
    expect(voice.playing.value).toBe(true)
    b.hide()
    expect(voice.playing.value).toBe(false)
    b.say(greetings.wry, true, true)
    voice.play()
    expect(play).toHaveBeenCalledTimes(2)
  })

  it('drops stalled downloads and ignores late completion or a changed line', async () => {
    dailyVoice.value = true
    const { b, voice } = setup()
    let finish!: () => void
    play.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    voice.play()
    await vi.advanceTimersByTimeAsync(3801)
    expect(b.holding.value).toBe(false)
    expect(voice.failed.value).toBe(true)
    b.say('另一句', true, true)
    finish()
    await vi.advanceTimersByTimeAsync(10)
    expect(voice.playing.value).toBe(false)
    expect(voice.available.value).toBe(false)
    expect(voice.failed.value).toBe(false)
  })

  it('allows immediate play during the lead-in without a second start', async () => {
    dailyVoice.value = true
    const { voice } = setup()
    voice.play()
    expect(voice.label.value).toBe('播放这句 AI 语音')
    vi.advanceTimersByTime(750)
    voice.toggle()
    await vi.advanceTimersByTimeAsync(1500)
    expect(voice.label.value).toBe('停止播放')
    expect(play).toHaveBeenCalledOnce()
    expect(voice.beat.value?.face).toBe('wait')
    player.currentTime = 1.1
    player.ontimeupdate?.()
    expect(voice.beat.value?.face).toBe('excite')
  })

  it('cancels a pending greeting if the visitor starts music or leaves', () => {
    dailyVoice.value = true
    const { voice, blocked } = setup()
    voice.play()
    vi.advanceTimersByTime(1350)
    blocked.value = true
    blocked.value = false
    vi.advanceTimersByTime(3000)
    expect(play).not.toHaveBeenCalled()
    expect(voice.beat.value).toBeUndefined()
  })

  it('leaves at least two seconds to replay a completed recording, even after late clicks', async () => {
    const { voice, b } = setup()
    vi.advanceTimersByTime(5000)
    expect(b.visible.value).toBe(true)
    voice.toggle()
    await vi.advanceTimersByTimeAsync(2110)
    player.onended?.()
    expect(voice.label.value).toBe('重播这句 AI 语音')
    expect(voice.beat.value).toBeUndefined()
    vi.advanceTimersByTime(1999)
    expect(b.visible.value).toBe(true)
    vi.advanceTimersByTime(260)
    expect(b.visible.value).toBe(false)
  })

  it('holds the bubble for a replay and stops at once on opt-out', async () => {
    dailyVoice.value = true
    const { b, voice } = setup()
    vi.advanceTimersByTime(5000)
    voice.toggle()
    await vi.advanceTimersByTimeAsync(1300)
    expect(b.visible.value).toBe(true)
    dailyVoice.value = false
    expect(voice.playing.value).toBe(false)
    vi.advanceTimersByTime(300)
    expect(b.visible.value).toBe(false)
  })
})
