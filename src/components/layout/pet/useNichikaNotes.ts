import { shallowRef, watch, type Ref } from 'vue'
import { useAudioAnalyzer } from '@/composables/useAudioAnalyzer'
import type { LyricLine } from '@/lib/lrc'
import { useMusicStore } from '@/stores/music'
import { pick } from './nichikaLife'
import { NOTE_SYMBOLS, type SingingNote } from './state'
import { usePetTasks } from './usePetTasks'

export function useNichikaNotes(visible: () => boolean, line: Ref<LyricLine | null>, mouth: () => number) {
  const music = useMusicStore()
  const { audioEl } = useAudioAnalyzer()
  const tasks = usePetTasks()
  const notes = shallowRef<SingingNote[]>([])
  let id = 0
  let last = -Infinity
  let jitter = 0

  // Use the player's timeupdate events. A seek never replays missed batches.
  watch(() => visible() ? music.currentTime : null, time => {
    if (time === null) {
      notes.value = []
      last = -Infinity
      return
    }
    const audio = audioEl.value
    if (!audio || audio.paused || audio.seeking || audio.ended || audio.readyState < 3) return
    const vocal = !!line.value
    if (!vocal && music.duet) return
    const now = performance.now()
    if (now - last < (vocal ? 1100 : 3400) + jitter) return
    last = now
    jitter = Math.random() * 750

    // Percentages keep the two trails beside her cheeks as the portrait resizes.
    const count = vocal ? 1 + Math.round(2 * mouth()) : 1
    const batch = Array.from({ length: count }, (_, i) => ({
      id: ++id,
      x: 50 + (id % 2 ? 1 : -1) * (26 + Math.random() * 5),
      y: 23 + Math.random() * 6,
      symbol: pick(NOTE_SYMBOLS),
      hue: pick([164, 199, 266, 327, 22]),
      delay: i * (160 + Math.random() * 90),
    }))
    tasks.addEffects(notes, batch, 2500)
  }, { immediate: true })
  return notes
}
