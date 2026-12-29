import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { singingLines } from './singingCues'
import { useSpineSinging } from './useSpineSinging'
import { useSpeechBubble } from './useSpeechBubble'

const music = reactive({ currentSong: { filename: 'a', hasLyrics: true }, isPlaying: false, currentTime: 1 })
const audio = { currentTime: 1, paused: false, seeking: false, ended: false, readyState: 4 }
const signal = ref(true)
const cancel = vi.fn()
const request = vi.fn<(song: unknown, done: (data: Uint8Array) => void) => typeof cancel>(() => cancel)
const lyrics = vi.fn()
vi.mock('@/stores/music', () => ({ useMusicStore: () => music }))
vi.mock('@/composables/useAudioAnalyzer', () => ({ useAudioAnalyzer: () => ({ audioEl: { value: audio }, hasSignal: signal }) }))
vi.mock('@/api/music', () => ({ getLyrics: (file: string) => lyrics(file) }))
vi.mock('@/lib/lip-sync', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/lip-sync')>(),
  requestMouthTrack: (song: unknown, done: (data: Uint8Array) => void) => request(song, done),
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  Object.assign(music, { currentSong: { filename: 'a', hasLyrics: true }, isPlaying: false, currentTime: 1 })
  Object.assign(audio, { currentTime: 1, paused: false, seeking: false })
  signal.value = true
})

it('samples the playback clock only on a sung line, reuses a paused track and falls back while processing', async () => {
  vi.stubGlobal('document', { hidden: false })
  lyrics.mockResolvedValue('[00:00.20]一句歌词\n[00:14.00]下一句')
  const scope = effectScope()
  try {
    const bubble = useSpeechBubble()
    const { mouth } = scope.run(() => useSpineSinging(bubble, () => false))!
    expect(request).not.toHaveBeenCalled()
    music.isPlaying = true
    await nextTick()
    await nextTick()
    expect(bubble.original.value).toBe('一句歌词')
    expect(mouth()).toBeGreaterThan(0)
    signal.value = false
    expect(mouth()).toBe(0)
    const frames = new Uint8Array(480)
    frames[24] = 255
    request.mock.calls[0]![1](frames)
    expect(mouth()).toBe(1)
    audio.seeking = true
    expect(mouth()).toBe(0)
    audio.seeking = false
    audio.currentTime = 1.5
    expect(mouth()).toBe(0)
    music.currentTime = 9
    await nextTick()
    // Only 6.8 seconds of blank space before the next line.
    expect(bubble.visible.value).toBe(false)
    music.isPlaying = false
    await nextTick()
    expect(bubble.visible.value).toBe(false)
    music.isPlaying = true
    await nextTick()
    expect(request).toHaveBeenCalledTimes(1)
    Object.assign(music.currentSong, { lipSyncVersion: 'alternate' })
    await nextTick()
    expect(request).toHaveBeenCalledTimes(2)
    expect(lyrics).toHaveBeenCalledOnce()
  } finally { scope.stop() }
  expect(cancel).toHaveBeenCalledTimes(2)
})

it('ignores late lyrics after switching to an instrumental and releases the old request', async () => {
  let finish!: (text: string) => void
  lyrics.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  music.isPlaying = true
  const scope = effectScope()
  try {
    const bubble = useSpeechBubble()
    const { mouth } = scope.run(() => useSpineSinging(bubble, () => false))!
    music.currentSong = { filename: 'b', hasLyrics: false }
    await nextTick()
    finish('[00:00.00]这句属于上一首')
    await nextTick()
    expect(bubble.visible.value).toBe(false)
    music.currentTime = 2
    await nextTick()
    expect(bubble.mode.value).toBe('notes')
    expect(bubble.visible.value).toBe(true)
    music.currentTime = 4
    await nextTick()
    expect(bubble.visible.value).toBe(false)
    expect(mouth()).toBe(0)
    expect(request).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledOnce()
  } finally { scope.stop() }
})

it('briefly shows notes once in a long break and restores the lyric on seek', async () => {
  lyrics.mockResolvedValue('[00:01]一\n[00:29]二')
  music.isPlaying = true
  const scope = effectScope()
  try {
    const bubble = useSpeechBubble()
    scope.run(() => useSpineSinging(bubble, () => false))
    await nextTick()
    await nextTick()
    for (const [time, visible] of [[8.2, false], [9.5, true], [11.7, false], [21, false]] as const) {
      music.currentTime = time
      await nextTick()
      expect(bubble.visible.value).toBe(visible)
      if (visible) expect(bubble.mode.value).toBe('notes')
    }
    music.currentTime = 2
    await nextTick()
    expect(bubble.mode.value).toBe('lyric')
    expect(bubble.visible.value).toBe(true)
  } finally { scope.stop() }
})

it('matches the original lyric, follows seeks and softens valleys without suppressing sustained notes', async () => {
  vi.stubGlobal('document', { hidden: false })
  lyrics.mockResolvedValue('[00:00.00]Moon\n[00:00.00]月亮\n[00:02.00]me')
  const scope = effectScope()
  try {
    const { mouth, vowel } = scope.run(() => useSpineSinging(useSpeechBubble(), () => false))!
    music.isPlaying = true
    await nextTick()
    await nextTick()
    const frames = new Uint8Array(96).fill(190)
    frames[24] = 65
    request.mock.calls[0]![1](frames)
    expect(mouth()).toBeLessThan(.07)
    audio.currentTime = 1.8
    expect(vowel()).toBe('round')
    expect(mouth()).toBeCloseTo(190 / 255)
    audio.seeking = true
    expect(vowel()).toBe('neutral')
    audio.seeking = false
    // No timeupdate yet. The connected note must continue into the next line.
    music.currentTime = 1.95
    for (const time of [2, 2.03, 2.14, 3.85]) {
      audio.currentTime = time
      expect(mouth()).toBeCloseTo(190 / 255)
    }
    expect(vowel()).toBe('wide')
    audio.currentTime = 1.8
    expect(vowel()).toBe('round')
  } finally {
    scope.stop()
  }
})

it('applies recording cues only to matching lyrics and preserves duet cutoffs', () => {
  const lines = [{ time: 44.51, texts: ['Moon'] }, { time: 175.57, texts: ['You'] }]
  const version = '729847f8f527fbc7d1d9'
  expect(singingLines(lines, 'a different take')).toBe(lines)
  const timed = singingLines(lines, version)
  expect(timed[0]!.sustain?.[1]).toBe(46.457)
  expect(timed[1]!.end).toBe(183.187)
  expect(singingLines([{ ...lines[1]!, end: 180 }], version)[0]!.end).toBe(180)
  expect(singingLines([{ ...lines[1]!, texts: ['star'] }], version)[0]!.sustain).toBeUndefined()
  expect(lines[1]).not.toHaveProperty('end')
})

it('closes over backing vocals and sings only the measured wordless solos without another lyric', async () => {
  vi.stubGlobal('document', { hidden: false })
  Object.assign(music, { currentSong: { filename: 'clip', hasLyrics: true, lipSyncVersion: '729847f8f527fbc7d1d9' } })
  lyrics.mockResolvedValue('[02:22.920]moon\n[02:26.000]\n[02:34.570]calling\n[02:38.350]\n[02:47.320]next')
  const scope = effectScope()
  try {
    const { mouth, vowel, line } = scope.run(() => useSpineSinging(useSpeechBubble(), () => false))!
    music.isPlaying = true
    await nextTick()
    await nextTick()
    request.mock.calls[0]![1](new Uint8Array(24 * 180).fill(192))
    for (const t of [145.9, 155, 163.74, 160.35, 165.8, 167.5]) {
      audio.currentTime = music.currentTime = t
      expect(mouth()).toBeGreaterThan(.5)
      if (t >= 160 && t < 166) {
        expect(line.value).toBeNull()
        expect(vowel()).toBe('open')
      }
    }
    for (const t of [146, 150, 154.4, 158.35, 162.8, 165.88, 166.9, 147]) {
      audio.currentTime = music.currentTime = t
      expect(line.value).toBeNull()
      expect(mouth()).toBe(0)
      expect(vowel()).toBe('neutral')
    }
  } finally {
    scope.stop()
  }
})

it('closes between duet parts and reopens on the media clock before the next UI update', async () => {
  vi.stubGlobal('document', { hidden: false })
  const duet = {
    nichika: {
      lines: [{ time: .5, end: 1.5, texts: ['Moon'] }, { time: 3, end: 4, texts: ['You'] }],
      mouth: new Uint8Array(120).fill(200),
    },
    priestess: {
      lines: [{ time: 1.5, end: 3, texts: ['partner'] }],
      mouth: new Uint8Array(120),
    },
  }
  Object.assign(music, { duet, isPlaying: true })
  const scope = effectScope()
  try {
    const { mouth, vowel } = scope.run(() => useSpineSinging(useSpeechBubble(), () => false))!
    for (const t of [0, 1.5, 2.99, 4]) {
      audio.currentTime = t
      expect(mouth()).toBe(0)
      expect(vowel()).toBe('neutral')
    }
    music.currentTime = 2.95
    await nextTick()
    audio.currentTime = 3.01
    expect(mouth()).toBeCloseTo(200 / 255)
    audio.currentTime = 3.8
    expect(vowel()).toBe('round')
  } finally {
    scope.stop()
    Object.assign(music, { duet: undefined })
  }
})

it('shows notes for each scored vocalise without an interlude cooldown, text or energy fallback', async () => {
  vi.stubGlobal('document', { hidden: false })
  Object.assign(music, { currentSong: { filename: 'solo', hasLyrics: true, lyricsVersion: 'v2', lipSyncVersion: 'v2' } })
  lyrics.mockResolvedValue('[tonks-srt:1]\n[02:34.570]calling\n[02:38.350]\n[02:47.320]next\n[02:55.570]\n' +
    '[tonks-voice-v1:{"rows":[],"breaths":[],"vocalises":[[160370,163090,"round"],[163710,165610,"round"]]}]')
  const scope = effectScope()
  try {
    const bubble = useSpeechBubble()
    const { mouth, vowel, phrase, line } = scope.run(() => useSpineSinging(bubble, () => false))!
    music.isPlaying = true
    await nextTick()
    await nextTick()
    audio.currentTime = 161
    expect(mouth()).toBe(0)
    request.mock.calls[0]![1](new Uint8Array(24 * 180).fill(192))
    for (const t of [159, 160.37, 163.09, 163.71, 165.61, 164, 161]) {
      audio.currentTime = music.currentTime = t
      await nextTick()
      const active = t >= 160.37 && t < 163.09 || t >= 163.71 && t < 165.61
      expect(mouth() > 0).toBe(active)
      expect(vowel()).toBe(active ? 'round' : 'neutral')
      expect(line.value).toBeNull()
      expect(!!phrase.value).toBe(active)
      expect(bubble.visible.value).toBe(active)
      if (active) expect(bubble.mode.value).toBe('notes')
    }
    music.isPlaying = false
    await nextTick()
    expect(bubble.visible.value).toBe(false)
    music.isPlaying = true
    await nextTick()
    expect(bubble.visible.value).toBe(true)
    expect(bubble.mode.value).toBe('notes')
    music.currentTime = 168
    await nextTick()
    expect(line.value?.texts).toEqual(['next'])
    expect(bubble.mode.value).toBe('lyric')
  } finally { scope.stop() }
})

it.each([
  ['Talking to the moon', '02:24.000'],
  ['Talking to you', '02:26.060'],
])('skips the +4 bridge with an edited lead line or cutoff (%s, %s)', async (text, end) => {
  vi.stubGlobal('document', { hidden: false })
  Object.assign(music, { currentSong: { filename: 'moon', hasLyrics: true, lipSyncVersion: '729847f8f527fbc7d1d9' } })
  lyrics.mockResolvedValue('[tonks-srt:1]\n[02:22.920]' + text + '\n[' + end + ']\n[02:34.570]next\n[02:38.350]')
  const scope = effectScope()
  try {
    const { sampleSong } = scope.run(() => useSpineSinging(useSpeechBubble(), () => false))!
    music.isPlaying = true
    await nextTick()
    await nextTick()
    request.mock.calls[0]![1](new Uint8Array(4200).fill(200))
    audio.currentTime = 150.5
    const out = { side: 0, lift: 0 }
    sampleSong(out)
    expect(out).toEqual({ side: 0, lift: 0 })
  } finally { scope.stop() }
})

it('only sways in the marked +4 bridge and never drives the jaw from the backing cue', async () => {
  vi.stubGlobal('document', { hidden: false })
  Object.assign(music, { currentSong: { filename: 'moon', hasLyrics: true, lipSyncVersion: '729847f8f527fbc7d1d9' } })
  lyrics.mockResolvedValue('[tonks-srt:1]\n[02:22.920]Talking to the moon\n[02:26.060]\n[02:34.570]next\n[02:38.350]')
  const scope = effectScope()
  try {
    const bubble = useSpeechBubble()
    const { sampleSong, mouth } = scope.run(() => useSpineSinging(bubble, () => false))!
    music.isPlaying = true
    await nextTick()
    await nextTick()
    const sample = () => {
      const out = { side: 0, lift: 0 }
      sampleSong(out)
      return out.side
    }
    audio.currentTime = 150.5
    expect(sample()).toBe(0)
    request.mock.calls[0]![1](new Uint8Array(4200).fill(200))
    expect(sample()).toBeCloseTo(-.96)
    expect(mouth()).toBe(0)
    audio.seeking = true
    expect(sample()).toBe(0)
    audio.seeking = false
    audio.currentTime = 147.3
    expect(sample()).toBeCloseTo(.91)
    audio.paused = true
    expect(sample()).toBe(0)
    audio.paused = false
    Object.assign(music.currentSong, { lipSyncVersion: 'other' })
    await nextTick()
    request.mock.calls.at(-1)![1](new Uint8Array(4200).fill(200))
    expect(sample()).toBe(0)
  } finally { scope.stop() }
})
