import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { findReaction, reactionPicker } from '@/lib/petReactions'
import dialogue from '@/data/pet-dialogue-nichika.json'
import { usePetReactions } from '@/composables/usePetReactions'
import { useSpeechBubble } from './useSpeechBubble'
import { reactionPose, useNichikaReactions } from './useNichikaReactions'

vi.mock('@/stores/petEnv', () => ({ usePetEnvStore: () => ({ isQuestionActive: false }) }))

describe('Nichika reaction priority', () => {
  let scope: ReturnType<typeof effectScope>
  beforeEach(() => {
    vi.useFakeTimers()
    vi.advanceTimersByTime(1000)
    scope = effectScope()
    vi.spyOn(reactionPicker, 'mark').mockImplementation(() => {})
  })
  afterEach(() => {
    scope.stop()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  function setup() {
    const busy = ref(false)
    const bubble = useSpeechBubble()
    const reactions = scope.run(() => useNichikaReactions(bubble, () => busy.value))!
    return { bubble, busy, reactions }
  }

  it('pairs every poke with her own image, after the line has been read', () => {
    const { bubble, reactions } = setup()
    for (const { text, reaction } of dialogue.poke) {
      expect(reactions.reply(text, reaction)).toBe(true)
      expect(bubble.text.value).toBe(text)
      expect(bubble.emoji.value).toBe('')
      vi.advanceTimersByTime(2000 + Array.from(text).length * 295)
      expect(bubble.mode.value).toBe('emoji')
      expect(bubble.emoji.value).toBe(findReaction('nichika', reaction)?.src)
    }
    expect(reactionPicker.mark).toHaveBeenCalledTimes(dialogue.poke.length)
    expect(reactionPose(findReaction('nichika', 'n_startle')!.src)).toEqual(['surp1', 'surp'])
    expect(reactionPose(findReaction('nichika', 'n_wave')!.src)).toEqual(['smile1', 'smile'])
  })

  it.each([250, 2400])('yields to playback at %i ms and never clears lyrics', async delay => {
    const { bubble, busy, reactions } = setup()
    reactions.reply('在叫我吗？', 'n_curious')
    vi.advanceTimersByTime(delay)
    busy.value = true
    await nextTick()
    expect(bubble.visible.value).toBe(false)
    bubble.showLyric('第一句')
    await nextTick()
    reactions.idle()
    expect(reactions.reply('又见面了。', 'n_wave')).toBe(false)
    vi.advanceTimersByTime(6000)
    expect(bubble.isMusicMode()).toBe(true)
    expect(bubble.original.value).toBe('第一句')
    if (delay < 1000) expect(reactionPicker.mark).not.toHaveBeenCalled()
  })

  it('cancels the queued AI picture even if a dialog quickly reopens and closes', async () => {
    const { bubble, busy, reactions } = setup()
    bubble.showStatus('thinking')
    expect(reactions.reply('在吗？', 'n_wave')).toBe(false)
    usePetReactions('nichika', bubble).sayReply('一起听歌吧。', 'n_music')
    busy.value = true
    await nextTick()
    expect(bubble.text.value).toBe('一起听歌吧。')
    busy.value = false
    await nextTick()
    vi.advanceTimersByTime(5000)
    expect(bubble.visible.value).toBe(false)
    expect(reactionPicker.mark).not.toHaveBeenCalled()
  })

  it('keeps the selected face independent of sticker cooldown and scoped to one reply', () => {
    const { bubble, reactions } = setup()
    vi.spyOn(reactionPicker, 'reply').mockReturnValue(undefined)
    expect(reactions.reply('安可？我还没唱呢。', 'n_star', ['anger1', 'smile', 'excite'])).toBe(true)
    expect(reactions.expression()).toEqual(['anger1', 'smile', 'excite'])
    bubble.say('新的台词。', true, true)
    expect(reactions.expression()).toBeUndefined()
    bubble.showStatus('thinking')
    expect(reactions.canReply()).toBe(false)
  })

  it('lets idle pictures fill only quiet gaps', () => {
    const { bubble, busy, reactions } = setup()
    vi.spyOn(reactionPicker, 'local').mockReturnValue({ ...findReaction('nichika', 'n_rest')!, imageOnly: true })
    busy.value = true
    reactions.idle()
    expect(bubble.visible.value).toBe(false)
    busy.value = false
    reactions.idle()
    expect(bubble.emoji.value).toBe(findReaction('nichika', 'n_rest')!.src)
    expect(reactionPicker.mark).toHaveBeenCalledOnce()
  })
})
