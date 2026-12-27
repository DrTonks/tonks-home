import { describe, expect, it } from 'vitest'
import { bubbleImageTranslate, createReactionPicker, findReaction, legacyReaction, petReactions } from './petReactions'

describe('pet reaction policy', () => {
  it('centers bottom-aligned artwork without shifting opaque or unknown images', () => {
    const art = findReaction('live2d', 'u_cute')!
    // This 162px sticker has 24 transparent rows above its artwork and none below.
    expect(bubbleImageTranslate(art.src)).toBe('0 -7.41%')
    expect(bubbleImageTranslate(findReaction('static', 'quiet_happy')!.src)).toBeUndefined()
    expect(bubbleImageTranslate('/assets/emoji/other.png')).toBeUndefined()
  })
  it('keeps persona-exclusive images separate and recognizes the old image pool', () => {
    expect(findReaction('live2d', 'quiet_happy')).toBeUndefined()
    expect(findReaction('static', 'u_cheer')).toBeUndefined()
    expect(findReaction('static', 'u_drink')?.pets).toContain('static')
    expect(findReaction('live2d', 'u_tv_think')?.src).toContain('/bilibili/')
    expect(findReaction('static', 'u_tv_think')).toBeUndefined()
    expect(legacyReaction('static', '/assets/emoji/happy-1.jpg')?.id).toBe('quiet_happy')
    expect(legacyReaction('live2d', '/assets/emoji/happy-1.jpg')).toBeUndefined()
    expect(findReaction('static', 'https://example.com/a.png')).toBeUndefined()
  })
  it('keeps Nichika’s local and AI reactions in her own pack', () => {
    const picker = createReactionPicker(() => 0, () => 0)
    const images = petReactions.filter(item => item.pets.includes('nichika'))
    expect(new Set(images.map(item => item.src)).size).toBe(images.length)
    for (const item of images) {
      expect(item.pets).toEqual(['nichika'])
      expect(item.src).toMatch(/^\/emojis\/v1\/nichika\/[a-z0-9_-]+\.webp$/)
      expect(legacyReaction('nichika', item.src)?.id).toBe(item.id)
    }
    expect(picker.local('nichika', 'happy')?.src).toContain('/nichika/')
    expect(createReactionPicker(() => 0, () => .29).local('nichika', 'idle')?.imageOnly).toBe(true)
    expect(createReactionPicker(() => 0, () => .30).local('nichika', 'idle')).toBeUndefined()
    expect(picker.reply('nichika', 'n_music')?.src).toBe('/emojis/v1/nichika/music.webp')
    expect(picker.reply('nichika', 'n_music')?.id).toBe('n_music')
    expect(picker.reply('static', 'n_music')).toBeUndefined()
    expect(picker.reply('live2d', 'n_music')).toBeUndefined()
    expect(picker.reply('nichika', 'quiet_happy')).toBeUndefined()
    expect(picker.reply('nichika', 'u_cheer')).toBeUndefined()
  })
  it('shares cooldown across characters and avoids recent repeats', () => {
    let time = 0
    const picker = createReactionPicker(() => time, () => 0)
    const first = picker.local('static', 'happy')!
    expect(first).toBeDefined()
    picker.mark(first)
    expect(picker.local('live2d', 'happy')).toBeUndefined()
    expect(picker.reply('static', first.id)).toBeUndefined()
    time += 45000
    expect(picker.reply('static', first.id)).toBeUndefined()
    expect(picker.local('live2d', 'happy')?.pets).toContain('live2d')
  })
  it('never substitutes unrelated scenes', () => {
    expect(createReactionPicker(Date.now, () => 0).local('live2d', 'threat')).toBeUndefined()
    expect(petReactions.every(r => r.src.startsWith('/emojis/') && r.label)).toBe(true)
  })
  it('partitions pure-picture and sequential replies without multiplying probabilities', () => {
    expect(createReactionPicker(Date.now, () => .399).local('static', 'happy')?.imageOnly).toBe(true)
    expect(createReactionPicker(Date.now, () => .4).local('static', 'happy')?.imageOnly).toBe(false)
    expect(createReactionPicker(Date.now, () => .599).local('static', 'happy')?.imageOnly).toBe(false)
    expect(createReactionPicker(Date.now, () => .6).local('static', 'happy')).toBeUndefined()
    expect(createReactionPicker(Date.now, () => .299).local('live2d', 'happy')?.imageOnly).toBe(true)
    expect(createReactionPicker(Date.now, () => .3).local('live2d', 'happy')?.imageOnly).toBe(false)
    expect(createReactionPicker(Date.now, () => .599).local('live2d', 'happy')?.imageOnly).toBe(false)
    expect(createReactionPicker(Date.now, () => .6).local('live2d', 'happy')).toBeUndefined()
    const legacy = legacyReaction('static', '/assets/emoji/happy-1.jpg')!
    expect(createReactionPicker(Date.now, () => .99).local('static', 'happy', legacy)?.imageOnly).toBe(true)
  })
})
