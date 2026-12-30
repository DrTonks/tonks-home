import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, effectScope, nextTick, onBeforeUnmount, ref, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { deleteMusic, getLyrics, getMusicList } from '@/api/music'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { useMusicStore } from '@/stores/music'
import { usePetEnvStore } from '@/stores/petEnv'
import { createPetState, FRAMES } from './state'
import { usePetAutonomy } from './usePetAutonomy'
import { isDuetArtist, parseDuetLrc } from '@/lib/duet'
import { useLive2DSinging } from './live2d/useLive2DSinging'
import { useSongGuest } from './useSongGuest'
import { useSpineSinging } from './useSpineSinging'
import { usePetLyrics } from './usePetLyrics'
import { useCameoMusic } from './useCameoMusic'
import { usePetSinging } from './usePetSinging'
import { usePetWalk } from './usePetWalk'
import { useSpeechBubble } from './useSpeechBubble'

vi.mock('@/api/music', () => ({
  deleteMusic: vi.fn(), getLyrics: vi.fn(), getMusicList: vi.fn(), getMusicStreamUrl: (file: string) => '/music/' + file,
}))
vi.mock('./drawWalk', () => ({ drawProfile() {} }))

// Keep the song timers and the display clock independent. Missing a frame
// must not prevent the player from receiving a new audio signal.
const host = createRenderer<object, object>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  parentNode: () => null, nextSibling: () => null,
  patchProp() {}, insert() {}, remove() {}, setText() {}, setElementText() {},
})
const frames = new Map<number, FrameRequestCallback>()
const { audioEl, hasSignal } = useAudioAnalyzer()
let unmount: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  setActivePinia(createPinia())
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    hidden: false, hasFocus: () => true, querySelector: () => null,
  }))
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    innerWidth: 1600, innerHeight: 900,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  }))
  vi.stubGlobal('Image', class { async decode() {} })
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.mocked(getLyrics).mockResolvedValue('[00:01]A\n[00:10]B\n[00:45]C')
  const store = useMusicStore()
  store.songs = [{ filename: 'song.mp3', title: 'Test', artist: 'Test', hasLyrics: true }]
  store.play(0)
  store.currentTime = 30
  audioEl.value = Object.assign(new EventTarget(), {
    paused: false, ended: false, seeking: false, readyState: 4, currentTime: 30, duration: 120,
  }) as unknown as HTMLAudioElement
  hasSignal.value = true
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  hasSignal.value = false
  audioEl.value = null
  frames.clear()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function frame(ms: number) {
  vi.advanceTimersByTime(ms)
  const callbacks = [...frames.values()]
  frames.clear()
  for (const fn of callbacks) fn(performance.now())
}

async function mountPet() {
  const store = useMusicStore()
  const bubble = useSpeechBubble()
  let state!: ReturnType<typeof createPetState>
  let singing!: ReturnType<typeof usePetSinging>
  let walk!: ReturnType<typeof usePetWalk>
  let auto!: ReturnType<typeof usePetAutonomy>
  const app = host.createApp({
    setup() {
      state = createPetState()
      singing = usePetSinging(state, vi.fn())
      onBeforeUnmount(singing.stopAllSinging)
      const lyrics = usePetLyrics(state, bubble)
      walk = usePetWalk(state, bubble.isMusicMode, singing.putAwayMic, vi.fn(),
        vi.fn(), undefined, singing.takeMic)
      walk.root.value = { style: { translate: '' } } as HTMLElement
      const ctx = { save() {}, restore() {}, scale() {}, translate() {}, clearRect() {}, drawImage() {} }
      walk.canvas.value = { getContext: () => ctx } as unknown as HTMLCanvasElement
      auto = usePetAutonomy(state, walk, lyrics, () => bubble.visible.value)
      return () => null
    },
  })
  app.mount({})
  unmount = () => app.unmount()
  await nextTick()
  await nextTick()
  const start = vi.spyOn(walk, 'start')
  async function stroll() {
    expect(auto.check(performance.now(), false)).toBe(true)
    await start.mock.results[0]!.value
    expect(state.walking.value).toBe(true)
    expect(state.showFrame.value).toBe(FRAMES.idle)
    frame(700)
  }
  async function pause() {
    store.isPlaying = false
    hasSignal.value = false
    Object.assign(audioEl.value!, { paused: true })
    await nextTick()
  }
  return { state, auto, stroll, pause, store, singing, bubble }
}

it.each(['static', 'live2d', 'nichika'] as const)(
  'refreshes calibrated lyrics and restores the original without changing songs for %s',
  async resident => {
    const music = useMusicStore()
    usePetEnvStore().activePetType = resident
    vi.mocked(getLyrics).mockClear().mockImplementation(async (_, __, version) =>
      version ? '[00:29]精校' : '[00:29]原版')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    const scope = effectScope()
    try {
      const bubble = useSpeechBubble()
      if (resident === 'live2d') {
        const model = { internalModel: { on() {}, off() {} } }
        const live = scope.run(() => useLive2DSinging(shallowRef(model), bubble, ref(false), vi.fn(), vi.fn()))!
        await live.startSinging()
      } else if (resident === 'nichika') {
        scope.run(() => useSpineSinging(bubble, () => false))
      } else {
        const state = scope.run(() => createPetState())!
        state.singingState.value = 'singing-1'
        scope.run(() => usePetLyrics(state, bubble))
      }
      await nextTick()
      await nextTick()
      expect(bubble.original.value).toBe('原版')
      const base = music.songs[0]!
      for (const revision of ['a'.repeat(32), undefined]) {
        music.songs = [{ ...base, lyricsVersion: revision, lipSyncVersion: revision ?? 'base' }]
        await nextTick()
        await nextTick()
        await nextTick()
        expect(bubble.original.value).toBe(revision ? '精校' : '原版')
      }
      expect(vi.mocked(getLyrics).mock.calls.map(call => call[2])).toEqual([undefined, 'a'.repeat(32), undefined])
      expect(music.isPlaying).toBe(true)
      expect(music.currentTime).toBe(30)
    } finally { scope.stop() }
  },
)

describe('uploaded duet score', () => {
  const song = { filename: 'take.mp3', title: '合唱', artist: '七草日花,阿肆', hasLyrics: true }
  const mouth = btoa('\xff'.repeat(24 * 45))
  const nichika = { lines: [[30000, 34000, '日花独唱'], [35000, 38000, '日花和声']], mouth }
  const priestess = { lines: [[26000, 30000, '阿肆独唱'], [35000, 37000, '阿肆主唱']], mouth }
  function encode(parts: unknown) {
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(parts))))
    return '\uFEFF[tonks-duet-v1:' + encoded + ']\r\n[00:30.00]普通播放器'
  }
  const lrc = encode({ nichika, priestess })

  it('requires the partner and two valid parts, and keeps UTF-8 and millisecond timing', () => {
    expect(isDuetArtist(' 阿肆 ， 七草日花 ')).toBe(true)
    expect(isDuetArtist('七草日花，')).toBe(false)
    expect(isDuetArtist('七草日花,七草日花')).toBe(false)
    expect(parseDuetLrc(lrc)?.nichika.lines[0]).toEqual({ time: 30, end: 34, texts: ['日花独唱'] })
    expect(parseDuetLrc('[tonks-duet-v1:bad]')).toBeNull()
    expect(parseDuetLrc(encode({ nichika }))).toBeNull()
    expect(parseDuetLrc(encode({ nichika, priestess: { lines: [[1, 0, '无效']], mouth } }))).toBeNull()
    expect(parseDuetLrc(encode({ nichika, priestess: { lines: [[0, 110, '甲'], [109, 200, '乙']], mouth } }))).toBeNull()
    expect(parseDuetLrc(encode({ nichika, priestess: { lines: [[0, 45001, '超时']], mouth } }))).toBeNull()
    expect(parseDuetLrc(encode({ nichika, priestess: { ...priestess, mouth: btoa('a'.repeat(24 * 44)) } }))).toBeNull()
  })

  it('keeps both leads playable when optional backing cues are broken', () => {
    const pair = parseDuetLrc(lrc)
    for (const harmony of [
      { ...nichika, mouth: '!bad' },
      { lines: [[0, 100, '啊']], mouth: btoa('a'.repeat(24)) },
      { lines: [[500, 480, '啊']], mouth },
    ]) expect(parseDuetLrc(encode({ nichika, priestess, harmony }))).toEqual(pair)
  })

  it('keeps a refined trio on its own clock and drops the override on the next take', async () => {
    const music = useMusicStore()
    const harmony = { lines: [[35000, 36000, '和声']], mouth }
    const rows = [[1, [[35000, 35300, 'closed'], [35300, 38000, 'round']], [[35300, 35400]]]]
    const trio = (performance: unknown) => encode({ nichika: { ...nichika, performance }, priestess, harmony })
    vi.mocked(getLyrics).mockClear().mockResolvedValueOnce(trio({ rows, breaths: [] }))
      .mockResolvedValueOnce(trio({ rows, breaths: [], vocalises: [] }))
    music.songs = [song, { ...song, filename: 'other.mp3' }]
    const scope = effectScope()
    try {
      const spine = scope.run(() => useSpineSinging(useSpeechBubble(), () => !music.duet))!
      await nextTick()
      await nextTick()
      audioEl.value!.currentTime = 35.1
      expect(spine.vowel()).toBe('closed')
      audioEl.value!.currentTime = 35.3
      expect(spine.vowel()).toBe('round')
      audioEl.value!.currentTime = 34.7
      expect(spine.mouth()).toBe(0)
      music.play(1)
      await nextTick()
      await nextTick()
      music.currentTime = audioEl.value!.currentTime = 35.1
      await nextTick()
      expect(spine.vowel()).not.toBe('closed')
      expect(spine.line.value?.texts).toEqual(['日花和声'])
      expect(music.duet?.priestess.lines[1]?.texts).toEqual(['阿肆主唱'])
      expect(music.duet?.harmony?.lines[0]?.texts).toEqual(['和声'])
      expect(getLyrics).toHaveBeenCalledTimes(2)
    } finally { scope.stop() }
  })

  it('shares one LRC across solos, overlapping lines, seeking, pause and resume', async () => {
    const music = useMusicStore()
    music.songs = [song]
    music.isPlaying = false
    vi.mocked(getLyrics).mockClear().mockResolvedValue(lrc)
    const scope = effectScope()
    try {
      const guest = scope.run(useSongGuest)!
      const partner = useSpeechBubble()
      const spine = scope.run(() => useSpineSinging(partner, () => !music.duet))!
      const { bubble, state, pause } = await mountPet()
      expect(getLyrics).not.toHaveBeenCalled()
      music.play(0)
      await nextTick()
      await nextTick()
      expect(guest.guest.value).toBe(true)
      expect(guest.greeting.value).toBe('')
      expect(partner.original.value).toBe('日花独唱')
      expect(spine.mouth()).toBe(1)
      expect(bubble.visible.value).toBe(false)
      expect(state.showFrame.value).toBe(FRAMES.idle)
      const seek = async (time: number) => {
        audioEl.value!.currentTime = music.currentTime = time
        await nextTick()
        vi.advanceTimersByTime(100)
      }
      await seek(28)
      expect(bubble.original.value).toBe('阿肆独唱')
      expect(state.showFrame.value).toBe(FRAMES['singing-1'])
      expect(partner.visible.value).toBe(false)
      expect(spine.mouth()).toBe(0)
      await seek(36)
      expect(bubble.original.value).toBe('阿肆主唱')
      expect(partner.original.value).toBe('日花和声')
      await seek(37)
      expect(bubble.visible.value).toBe(false)
      expect(partner.mode.value).toBe('lyric')
      await pause()
      expect(guest.guest.value).toBe(false)
      expect(bubble.visible.value || partner.visible.value).toBe(false)
      music.togglePlay()
      await nextTick()
      expect(guest.guest.value).toBe(true)
      expect(getLyrics).toHaveBeenCalledTimes(1)
      music.stop()
      await nextTick()
      expect(guest.guest.value).toBe(false)
      expect(music.duet).toBeUndefined()
    } finally { scope.stop() }
  })

  it('dismisses the duet guest when deleting a playing take even if a solo alternate remains', async () => {
    const music = useMusicStore()
    const original = { filename: 'ECLIPSE_4a41e344.mp3', title: 'Eclipse', artist: 'Aimer' }
    const solo = { ...original, artist: "七草日花", filename: "solo.mp3", versionOf: original.filename }
    const take = { ...song, versionOf: original.filename }
    vi.mocked(getMusicList)
      .mockResolvedValueOnce({ success: true, music: [original, solo, take] })
      .mockResolvedValueOnce({ success: true, music: [original, solo] })
    vi.mocked(getLyrics).mockResolvedValueOnce(lrc)
    vi.mocked(deleteMusic).mockResolvedValueOnce({ success: true, deleted: take.filename })
    await music.fetchList()
    const scope = effectScope()
    try {
      const { guest, greeting } = scope.run(useSongGuest)!
      music.selectPerformance(original.filename, 'upload:' + take.filename)
      music.play(0)
      await nextTick()
      await nextTick()
      expect(music.duet).toBeTruthy()
      expect(guest.value).toBe(true)
      await music.remove(take.filename, original.filename)
      await nextTick()
      expect(music.currentSong).toEqual(original)
      expect(music.isPlaying).toBe(true)
      expect(guest.value).toBe(false)
      expect(greeting.value).toBe('')
    } finally { scope.stop() }
  })

  it('keeps a resident Nichika on her part when switching from the parent and restores her ordinary song', async () => {
    const music = useMusicStore()
    const env = usePetEnvStore()
    env.activePetType = 'nichika'
    music.songs[0]!.filename = 'parent.mp3'
    vi.mocked(getMusicList).mockResolvedValueOnce({
      success: true, music: [music.songs[0]!, { ...song, versionOf: 'parent.mp3' }],
    })
    await music.fetchList()
    vi.mocked(getLyrics).mockClear().mockImplementation(async name =>
      name === song.filename ? lrc : '[00:30]原版')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    const scope = effectScope()
    try {
      const visit = scope.run(useSongGuest)!
      const bubble = useSpeechBubble()
      scope.run(() => useSpineSinging(bubble, () => false))
      await nextTick()
      await nextTick()
      expect(bubble.original.value).toBe('原版')
      music.selectPerformance('parent.mp3', 'upload:take.mp3')
      await nextTick()
      await nextTick()
      expect(bubble.original.value).toBe('日花独唱')
      expect(visit.guest.value).toBe(false)
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(env.activePetType).toBe('nichika')
      music.selectPerformance('parent.mp3', undefined)
      await nextTick()
      await nextTick()
      expect(bubble.original.value).toBe('原版')
      expect(vi.mocked(getLyrics).mock.calls.map(([name]) => name)).toEqual(['parent.mp3', 'take.mp3', 'parent.mp3'])
    } finally { scope.stop() }
  })

  it('keeps a resident U animated and listening to a two-part duet, then returns the mic', async () => {
    const music = useMusicStore()
    const env = usePetEnvStore()
    env.activePetType = 'live2d'
    music.songs.push(song)
    music.songs[0]!.hasLyrics = false
    const model = { autoUpdate: true, renderable: true, internalModel: { on() {}, off() {} } }
    const scope = effectScope()
    vi.mocked(getLyrics).mockClear().mockResolvedValue(lrc)
    try {
      const notes = vi.fn()
      const bubble = useSpeechBubble()
      const live = scope.run(() => useLive2DSinging(shallowRef(model), bubble, ref(false), vi.fn(), vi.fn(), notes))!
      await live.startSinging()
      expect(live.isSinging.value).toBe(true)
      music.play(1)
      await nextTick()
      await nextTick()
      expect(live.isSinging.value).toBe(false)
      vi.advanceTimersByTime(2600)
      expect(model.autoUpdate && model.renderable).toBe(true)
      expect(bubble.visible.value).toBe(false)
      expect(notes).toHaveBeenCalledWith(2)
      expect(env.activePetType).toBe('live2d')
      music.togglePlay()
      await nextTick()
      notes.mockClear()
      vi.advanceTimersByTime(5000)
      expect(notes).not.toHaveBeenCalled()
      expect(model.autoUpdate && model.renderable).toBe(true)
      music.togglePlay()
      await nextTick()
      expect(notes).toHaveBeenCalledWith(2)
      music.play(0)
      await nextTick()
      vi.advanceTimersByTime(300)
      expect(model.autoUpdate && model.renderable && live.isSinging.value).toBe(true)
      expect(getLyrics).toHaveBeenCalledOnce()
    } finally { scope.stop() }
  })

  it.each(['live2d', 'static'] as const)('uses the backing part only on its cues with %s resident', async resident => {
    const music = useMusicStore()
    const env = usePetEnvStore()
    env.activePetType = resident
    const harmony = {
      lines: [[32000, 33300, '啊～'], [35500, 37000, '啊'], [43000, 44000, '尾句']],
      mouth: btoa('\x80'.repeat(24 * 45)),
    }
    vi.mocked(getLyrics).mockClear().mockResolvedValue(encode({ nichika, priestess, harmony }))
    vi.stubGlobal('fetch', vi.fn())
    music.songs[0]!.hasLyrics = false
    music.songs.push(song)
    music.play(1)
    const seek = async (t: number) => {
      audioEl.value!.currentTime = music.currentTime = t
      await nextTick()
    }
    await seek(25)
    await nextTick()
    const bubble = useSpeechBubble()
    const intro = vi.spyOn(bubble, 'showNotes')
    const notes = vi.fn()
    let render: (() => void) | undefined
    let mouth = -1
    const model = {
      autoUpdate: true, renderable: true,
      internalModel: {
        on(_: string, fn: () => void) { render = fn },
        off() { render = undefined },
        coreModel: { setParameterValueById(id: string, v: number) {
          if (id === 'ParamMouthOpenY') mouth = v
        } },
      },
    }
    const scope = effectScope()
    try {
      const live = scope.run(() => useLive2DSinging(shallowRef(model), bubble, ref(false), vi.fn(), vi.fn(), notes))!
      await live.startSinging()
      vi.advanceTimersByTime(2600)
      expect(model.autoUpdate && model.renderable).toBe(true)
      expect(live.isSinging.value).toBe(false)
      expect(notes).toHaveBeenCalledWith(2)
      expect(bubble.visible.value).toBe(false)
      notes.mockClear()
      await seek(31.8)
      expect(model.autoUpdate && model.renderable && live.isSinging.value).toBe(true)
      render?.()
      expect(mouth).toBe(0)
      expect(bubble.visible.value).toBe(false)
      // The audio clock crosses the cue before the next timeupdate.
      audioEl.value!.currentTime = 32.1
      render?.()
      expect(mouth).toBeCloseTo(128 / 255)
      expect(bubble.original.value).toBe('啊～')
      expect(notes).toHaveBeenCalledOnce()
      await seek(34)
      expect(live.isSinging.value).toBe(true) // Keep the mic through a short breath.
      render?.()
      expect(mouth).toBe(0)
      expect(bubble.visible.value).toBe(false)
      notes.mockClear()
      vi.advanceTimersByTime(2600)
      expect(notes).toHaveBeenCalledWith(2)
      expect(bubble.visible.value).toBe(false)
      await seek(36)
      expect(bubble.original.value).toBe('啊')
      music.currentSong!.lipSyncVersion = 'refreshed'
      await nextTick()
      expect(fetch).not.toHaveBeenCalled()
      music.togglePlay()
      await nextTick()
      vi.advanceTimersByTime(250)
      expect(model.autoUpdate && model.renderable).toBe(true)
      expect(render).toBeUndefined()
      expect(bubble.visible.value).toBe(false)
      music.togglePlay()
      await nextTick()
      expect(bubble.visible.value).toBe(true)
      expect(bubble.original.value).toBe('啊')
      await seek(39)
      expect(music.harmonyGuest).toBe(true) // A long break releases the mic, not the model.
      expect(render).toBeUndefined()
      notes.mockClear()
      vi.advanceTimersByTime(2600)
      expect(model.autoUpdate && model.renderable).toBe(true)
      expect(live.isSinging.value || bubble.visible.value).toBe(false)
      expect(notes).toHaveBeenCalledWith(2)
      await seek(43.2)
      expect(live.isSinging.value).toBe(true)
      expect(bubble.original.value).toBe('尾句')
      await seek(44.8)
      expect(live.isSinging.value).toBe(false)
      await seek(32.2)
      expect(model.renderable && bubble.visible.value).toBe(true)
      expect(intro).not.toHaveBeenCalled()
      music.play(0)
      await nextTick()
      expect(live.isSinging.value).toBe(resident === 'live2d')
      expect(bubble.visible.value).toBe(false)
      expect(getLyrics).toHaveBeenCalledOnce()
      expect(fetch).not.toHaveBeenCalled()
    } finally { scope.stop() }
  })

  it('shares a late request across rapid pauses and retries on resume after an offline response', async () => {
    const music = useMusicStore()
    music.songs.push(song)
    let finish!: (text: string) => void
    vi.mocked(getLyrics).mockClear()
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(lrc)
    music.play(1)
    await nextTick()
    music.togglePlay()
    await nextTick()
    music.togglePlay()
    await nextTick()
    expect(getLyrics).toHaveBeenCalledOnce()
    finish('')
    await nextTick()
    expect(music.duetPending).toBe(false)
    expect(music.duet).toBeNull()
    music.togglePlay()
    await nextTick()
    music.togglePlay()
    await nextTick()
    await nextTick()
    expect(getLyrics).toHaveBeenCalledTimes(2)
    expect(music.duet?.priestess.lines[0]?.texts).toEqual(['阿肆独唱'])
  })

  it.each([true, false])('reuses only a successful request settled while paused (success=%s)', async success => {
    const music = useMusicStore()
    music.songs.push(song)
    let finish!: (text: string) => void
    vi.mocked(getLyrics).mockClear()
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce(lrc)
    music.play(1)
    await nextTick()
    music.togglePlay()
    await nextTick()
    finish(success ? lrc : '')
    await nextTick()
    expect(music.duet).toBeUndefined()
    expect(getLyrics).toHaveBeenCalledOnce()
    music.togglePlay()
    await nextTick()
    await nextTick()
    expect(getLyrics).toHaveBeenCalledTimes(success ? 1 : 2)
    expect(music.duet?.priestess.lines[0]?.texts).toEqual(['阿肆独唱'])
  })

  it('ignores a delayed score after switching and falls back to the ordinary LRC on malformed data', async () => {
    const music = useMusicStore()
    music.songs.push(song)
    let complete!: (raw: string) => void
    vi.mocked(getLyrics).mockReturnValueOnce(new Promise(done => { complete = done }))
    music.play(1)
    await nextTick()
    expect(music.duetPending).toBe(true)
    music.play(0)
    await nextTick()
    complete(lrc)
    await nextTick()
    expect(music.duet).toBeUndefined()
    vi.mocked(getLyrics).mockClear().mockResolvedValue('[tonks-duet-v1:bad]\n[00:30.00]普通歌词')
    music.play(1)
    const { bubble } = await mountPet()
    await nextTick()
    expect(music.duet).toBeNull()
    expect(bubble.original.value).toBe('普通歌词')
    expect(getLyrics).toHaveBeenCalledOnce()
  })
})

describe('listening to Nichika', () => {
  it('puts the microphone away during a walk and resumes on the same signal', async () => {
    const filename = 'ECLIPSE_4a41e344.mp3'
    useMusicStore().songs[0]!.filename = filename
    useMusicStore().versions = [{ filename: 'cover.mp3', versionOf: filename, title: 'Eclipse', artist: '七草日花', isAiCover: true, hasLyrics: true, lipSyncVersion: 'voice-1' }]
    const { state, stroll, singing, store } = await mountPet()
    await stroll()
    store.selectPerformance(filename, 'upload:cover.mp3')
    await nextTick()
    frame(1600)
    singing.tryResumeSinging()
    frame(400)
    expect(state.singingState.value).toBeNull()
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    expect(frames.size).toBe(0)
    store.selectPerformance(filename, undefined)
    await nextTick()
    frame(310)
    expect(state.showFrame.value).toBe(FRAMES['singing-1'])
    expect(getLyrics).toHaveBeenCalledOnce()
  })

  it('never requests lyrics while listening and stops emitting on hide, pause and unmount', async () => {
    const filename = 'ECLIPSE_4a41e344.mp3'
    const music = useMusicStore()
    music.songs[0]!.filename = filename
    music.versions = [{ filename: 'cover.mp3', versionOf: filename, title: 'Eclipse', artist: '七草日花', isAiCover: true, hasLyrics: true, lipSyncVersion: 'voice-1' }]
    music.selectPerformance(filename, 'upload:cover.mp3')
    const { state, pause, store } = await mountPet()
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    expect(state.singingState.value).toBeNull()
    expect(getLyrics).not.toHaveBeenCalled()
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event('visibilitychange'))
    frame(5000)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    Object.assign(document, { hidden: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    await pause()
    frame(5000)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
    store.isPlaying = hasSignal.value = true
    await nextTick()
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    unmount?.()
    unmount = undefined
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('singing across an interlude walk', () => {
  it('keeps the microphone and stays seated through an instrumental break', async () => {
    const { state, auto } = await mountPet()
    state.seated.value = true
    expect(auto.check(performance.now(), false)).toBe(false)
    frame(320)
    expect(state.singingState.value).toBeTruthy()
    expect(state.action.value).toBe('sway')
    expect(state.walking.value).toBe(false)
  })

  it('returns to the microphone once without reloading the lyrics or restarting the intro', async () => {
    const { state, stroll, pause } = await mountPet()
    await stroll()
    frame(1600)
    expect(state.walking.value).toBe(false)
    expect(state.showFrame.value).toBe(FRAMES.idle)
    vi.advanceTimersByTime(90)
    expect(state.showFrame.value).toBe(FRAMES['singing-1'])
    expect(state.singingNotes.value).toHaveLength(0)
    expect(getLyrics).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(1)
    await pause()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cannot pick the microphone back up after a pause during the walk', async () => {
    const { state, stroll, pause } = await mountPet()
    await stroll()
    await pause()
    frame(260)
    vi.advanceTimersByTime(500)
    expect(state.walking.value).toBe(false)
    expect(state.singingState.value).toBeNull()
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the new singing timer when the final walk frame arrives after pause and resume', async () => {
    const { state, stroll, pause, store } = await mountPet()
    await stroll()
    await pause()
    vi.advanceTimersByTime(30)
    store.isPlaying = true
    Object.assign(audioEl.value!, { paused: false })
    await nextTick()
    vi.advanceTimersByTime(250)
    hasSignal.value = true
    await nextTick()
    const newTimer = state.t.singingTimer
    expect(newTimer).not.toBeNull()
    frame(20)
    expect(state.walking.value).toBe(false)
    expect(state.t.singingTimer).toBe(newTimer)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(30)
    await pause()
    vi.advanceTimersByTime(400)
    expect(state.showFrame.value).toBe(FRAMES.idle)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a live singing bounce when paused and lets old notes expire', async () => {
    const { state, pause } = await mountPet()
    frame(320)
    expect(state.actionProgress.value).toBeGreaterThan(0)
    expect(state.singingNotes.value.length).toBeGreaterThan(0)
    await pause()
    expect(frames.size).toBe(0)
    expect(state.action.value).toBe('idle')
    expect(state.actionProgress.value).toBe(0)
    vi.advanceTimersByTime(3500)
    expect(state.singingNotes.value).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the cooldown across collapse and remount within the same page', async () => {
    const original = await mountPet()
    await original.stroll()
    const deadline = usePetEnvStore().nextInterludeAt
    expect(deadline).toBeGreaterThanOrEqual(6500)
    expect(deadline).toBeLessThanOrEqual(9000)
    expect(usePetEnvStore().nextStrollAt).toBe(0)
    unmount?.()
    expect(vi.getTimerCount()).toBe(0)
    expect(frames.size).toBe(0)
    const reopened = await mountPet()
    expect(reopened.auto.check(deadline - 1, false)).toBe(false)
    expect(reopened.auto.check(deadline, false)).toBe(true)
  })
})

it('lets the portrait share the lyric clock and restores listening after a change of song', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
  const { store, bubble } = await mountPet()
  const scope = effectScope()
  const portrait = scope.run(() => useCameoMusic(bubble, () => true))!
  try {
    expect(portrait.singing.value).toBe(false)
    expect(portrait.sing()).toBe(true)
    // The fixture starts at 30s in a long interlude. Seek into the first sung line.
    store.currentTime = audioEl.value!.currentTime = 2
    await nextTick()
    expect(portrait.singing.value).toBe(true)
    expect(bubble.mode.value).toBe('lyric')
    expect(portrait.vocal()).toBeGreaterThan(0)
    audioEl.value!.currentTime = 0
    expect(portrait.vocal()).toBe(0)
    store.songs.push({ filename: 'plain.mp3', artist: 'test', title: 'plain' })
    store.play(1)
    await nextTick()
    expect(portrait.singing.value).toBe(false)
    expect(portrait.sing()).toBe(false)
    expect(store.currentIndex).toBe(1)
    store.isPlaying = false
    expect(portrait.sing()).toBe(true)
    expect(store.currentIndex).toBe(0)
  } finally { scope.stop() }
})
