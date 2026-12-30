import { computed, shallowRef, watch } from 'vue'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import { requestMouthTrack, sampleMouth } from '@/lib/lip-sync'
import { useMusicStore } from '@/stores/music'
import type { SpeechBubbleApi } from './useSpeechBubble'

// Share the resident's lyric clock. Only the portrait needs a separate mouth track.
export function useCameoMusic(lyrics: SpeechBubbleApi, active: () => boolean) {
  const music = useMusicStore()
  const { audioEl } = useAudioAnalyzer()
  const frames = shallowRef<Uint8Array>()
  const requested = shallowRef<string>()
  function singable(song: typeof music.currentSong) {
    return !!song && (song.hasLyrics || song.hasLipSync || !!song.lipSyncVersion) && song.artist?.trim() !== '七草日花'
  }
  const singing = computed(() => active() && music.isPlaying && !music.nichikaSource && !music.duetPending &&
    !!music.currentSong && (singable(music.currentSong) || !!music.duet) && (!!music.duet || music.currentSong.artist?.trim() === '普瑞赛斯' ||
      music.currentSong.filename === requested.value))
  watch(() => music.currentSong?.filename, name => {
    if (name !== requested.value) requested.value = undefined
  })
  watch([singing, () => music.currentSong, () => music.duet, () => music.currentSong?.lipSyncVersion],
    ([on, song, duet], _, cleanup) => {
      if (!on || !song || duet || !singable(song)) return
      const cancel = requestMouthTrack(song, track => { frames.value = track })
      cleanup(() => { cancel(); frames.value = undefined })
    }, { immediate: true })

  function vocal() {
    const media = audioEl.value
    if (!singing.value || !media || media.paused || media.seeking || media.readyState < 3) return 0
    const track = music.duet?.priestess.mouth ?? frames.value
    if (track) return sampleMouth(track, media.currentTime)
    return lyrics.isMusicMode() && lyrics.mode.value === 'lyric'
      ? .34 * Math.abs(Math.sin(media.currentTime * 11)) : 0
  }

  function sing() {
    if (!singable(music.currentSong)) {
      if (music.isPlaying) return false
      const index = music.songs.findIndex(song => singable(music.performanceFor(song.filename)?.upload ?? song))
      if (index < 0) return false
      music.play(index)
    }
    requested.value = music.currentSong?.filename
    if (!music.isPlaying) music.togglePlay()
    return true
  }
  return { music, singing, vocal, sing }
}
