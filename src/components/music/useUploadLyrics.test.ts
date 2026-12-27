import { describe, expect, it, vi } from 'vitest'
import { useUploadLyrics } from './useUploadLyrics'

const part = { lines: [[0, 1000, '合唱']], mouth: btoa('a'.repeat(24)) }
const payload = Buffer.from(JSON.stringify({ nichika: part, priestess: part })).toString('base64')
const ordinary = '[ar:甲,乙]\r\n[tonks-ai:1]\r\n[00:00.00]合唱'
const duet = '\uFEFF[tonks-duet-v1:' + payload + ']\r\n[ar:七草日花,阿肆]\r\n[tonks-ai:1]\r\n[00:00.00]合唱'
const lrc = (body: string) => new File([body], 'song.lrc')

describe('music upload LRC defaults', () => {
  it('passes SRT through without trying to decode a duet header', async () => {
    const form = useUploadLyrics()
    await form.setLyrics(lrc(duet))
    const file = new File(['timed'], 'track.SRT')
    const slice = vi.spyOn(file, 'slice')
    await form.setLyrics(file)
    expect(form.uploadLyrics.value).toBe(file)
    expect(form.uploadArtist.value).toBe('')
    expect(form.lyricsHint.value).toContain('起止时间')
    expect(form.readingLyrics.value).toBe(false)
    expect(slice).not.toHaveBeenCalled()
  })

  it('detects a UTF-16 duet with either byte order', async () => {
    for (const little of [true, false]) {
      const bytes = Buffer.from(duet, 'utf16le')
      const form = useUploadLyrics()
      await form.setLyrics(new File([new Uint8Array(little ? bytes : bytes.swap16())], 'duet.lrc'))
      expect(form.uploadArtist.value).toBe('七草日花,阿肆')
      expect(form.isAiCover.value).toBe(true)
    }
  })

  it('keeps the original file and defaults only from valid duet files', async () => {
    const form = useUploadLyrics()
    const file = lrc(duet)
    await form.setLyrics(file)
    expect(form.uploadLyrics.value).toBe(file)
    expect(form.uploadArtist.value).toBe('七草日花,阿肆')
    expect(form.isAiCover.value).toBe(true)
    expect(form.lyricsHint.value).toContain('已识别双人分词')
    await form.setLyrics(lrc(ordinary))
    expect(form.uploadArtist.value).toBe('')
    expect(form.isAiCover.value).toBe(false)
    expect(form.lyricsHint.value).toBe('')
    await form.setLyrics(lrc(duet.replace(payload, 'bad')))
    expect(form.lyricsHint.value).toContain('无效')
    expect(form.isAiCover.value).toBe(false)
  })

  it('announces U only for a playable backing part, even when replacing the lyrics', async () => {
    const form = useUploadLyrics()
    const withHarmony = (harmony: typeof part) => {
      const score = Buffer.from(JSON.stringify({ nichika: part, priestess: part, harmony })).toString('base64')
      return lrc(duet.replace(payload, score))
    }
    await form.setLyrics(withHarmony(part))
    expect(form.lyricsHint.value).toContain('已识别三人分词')
    expect(form.lyricsHint.value).toContain('U 酱')
    expect(form.lyricsHint.value).toContain('和声')
    expect(form.uploadArtist.value).toBe('七草日花,阿肆')
    form.uploadArtist.value = '阿肆'
    expect(form.lyricsHint.value).toContain('三人分词')
    expect(form.lyricsHint.value).toContain('逗号')
    form.uploadArtist.value = '阿肆，七草日花'
    await form.setLyrics(withHarmony({ ...part, mouth: '!' }))
    expect(form.lyricsHint.value).toContain('已识别双人分词')
    expect(form.lyricsHint.value).not.toContain('U 酱')
  })

  it('respects explicit edits and clears them on dialog close', async () => {
    const form = useUploadLyrics()
    form.uploadArtist.value = '手动填写'
    await form.setLyrics(lrc(duet))
    expect(form.uploadArtist.value).toBe('手动填写')
    expect(form.lyricsHint.value).toContain('逗号')
    form.isAiCover.value = false
    await form.setLyrics(null)
    expect(form.uploadLyrics.value).toBeNull()
    expect(form.lyricsHint.value).toBe('')
    await form.setLyrics(lrc(duet))
    expect(form.isAiCover.value).toBe(false)
    form.resetLyrics()
    expect(form.uploadArtist.value).toBe('')
    expect(form.uploadLyrics.value).toBeNull()
    await form.setLyrics(lrc(duet))
    expect(form.isAiCover.value).toBe(true)
  })

  it('ignores late reads after replacing or removing a file', async () => {
    const form = useUploadLyrics()
    let finish!: (text: string) => void
    const file = lrc(duet)
    const slice = new Blob()
    vi.spyOn(file, 'slice').mockReturnValue(slice)
    vi.spyOn(slice, 'text').mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const pending = form.setLyrics(file)
    await vi.waitFor(() => expect(slice.text).toHaveBeenCalled())
    expect(form.readingLyrics.value).toBe(true)
    await form.setLyrics(lrc(ordinary))
    finish(duet.slice(1))
    await pending
    expect(form.readingLyrics.value).toBe(false)
    expect(form.isAiCover.value).toBe(false)
    expect(form.uploadArtist.value).toBe('')
    expect(form.lyricsHint.value).toBe('')
  })
})
