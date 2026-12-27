import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Performance } from '@/lib/performances'
import { useSongDeletion } from './useSongDeletion'

const store = {
  performancesFor: vi.fn<() => Performance[]>(),
  remove: vi.fn(),
  replaceAudio: vi.fn(),
}
vi.mock('@/stores/music', () => ({ useMusicStore: () => store }))

const song = { filename: 'a.mp3', title: '世界上的另一个我', artist: '阿肆,郭采洁' }
const cover: Performance = {
  id: 'upload:b.mp3', artist: '阿肆,七草日花', isAiCover: true, audioUrl: '/b.mp3',
  upload: { ...song, filename: 'b.mp3', artist: '阿肆,七草日花', versionOf: song.filename },
}

describe('version deletion dialog', () => {
  beforeEach(() => {
    store.performancesFor.mockReturnValue([cover])
    store.replaceAudio.mockReset().mockResolvedValue({ success: true })
    store.remove.mockReset().mockResolvedValue({ success: true })
  })

  it('requires an explicit choice, discards it on cancel and submits only the chosen file', async () => {
    const dialog = useSongDeletion()
    dialog.request(song)
    expect(dialog.selected.value).toBeUndefined()
    await dialog.confirm()
    dialog.choice.value = song.filename
    dialog.cancel()
    await dialog.confirm()
    expect(store.remove).not.toHaveBeenCalled()

    dialog.request(song)
    expect(dialog.selected.value).toBeUndefined()
    dialog.choice.value = 'b.mp3'
    expect(dialog.selected.value).toMatchObject({ ai: true, artist: cover.artist })
    await dialog.confirm()
    expect(store.remove).toHaveBeenCalledWith('b.mp3', song.filename)
    expect(dialog.open.value).toBe(false)
  })

  it('explicitly scopes a main version deletion to its group and distinguishes duplicate names', async () => {
    store.performancesFor.mockReturnValue([{ ...cover, artist: song.artist }])
    const dialog = useSongDeletion()
    dialog.request(song)
    expect(dialog.versions.value.map(v => v.duplicate && v.filename)).toEqual(['a.mp3', 'b.mp3'])
    dialog.choice.value = song.filename
    await dialog.confirm()
    expect(store.remove).toHaveBeenCalledWith(song.filename, song.filename)
  })

  it('rejects an unknown target even for a formerly bundled song', async () => {
    const dialog = useSongDeletion()
    dialog.request({ ...song, filename: 'ECLIPSE_4a41e344.mp3' })
    dialog.choice.value = 'invalid'
    await dialog.confirm()
    expect(store.remove).not.toHaveBeenCalled()
    dialog.choice.value = 'b.mp3'
    await dialog.confirm()
    expect(store.remove).toHaveBeenCalledWith('b.mp3', 'ECLIPSE_4a41e344.mp3')
  })

  it('requires a singer and a new audio file, resets files on a singer change and never deletes', async () => {
    const dialog = useSongDeletion()
    dialog.request(song, 'replace')
    expect(dialog.canConfirm.value).toBe(false)
    dialog.choice.value = 'b.mp3'
    await dialog.confirm()
    expect(store.replaceAudio).not.toHaveBeenCalled()
    const audio = new File(['music'], 'new.MP3')
    const lyrics = new File(['lyrics'], 'new.lrc')
    dialog.audio.value = audio
    dialog.lyrics.value = lyrics
    expect(dialog.canConfirm.value).toBe(true)
    dialog.choice.value = song.filename
    expect(dialog.audio.value).toBeNull()
    expect(dialog.lyrics.value).toBeNull()
    expect(dialog.canConfirm.value).toBe(false)
    dialog.audio.value = audio
    const pending = dialog.confirm()
    dialog.cancel()
    await dialog.confirm()
    await pending
    expect(store.replaceAudio.mock.calls).toEqual([[song.filename, song.filename, audio, null]])
    expect(store.remove).not.toHaveBeenCalled()
    expect(dialog.open.value).toBe(false)
    expect(dialog.audio.value).toBeNull()
  })

  it('keeps both files when replacing an alternate fails and clears them on cancel', async () => {
    const dialog = useSongDeletion()
    dialog.request(song, 'replace')
    dialog.choice.value = 'b.mp3'
    const audio = new File(['music'], 'new.flac')
    const lyrics = new File(['lyrics'], 'new.srt')
    dialog.audio.value = audio
    dialog.lyrics.value = lyrics
    store.replaceAudio.mockRejectedValueOnce(new Error('版本列表已变化'))
    await dialog.confirm()
    expect(store.replaceAudio).toHaveBeenCalledWith('b.mp3', song.filename, audio, lyrics)
    expect(dialog.error.value).toContain('版本列表已变化')
    expect(dialog.open.value).toBe(true)
    expect(dialog.audio.value).toBe(audio)
    expect(dialog.lyrics.value).toBe(lyrics)
    dialog.cancel()
    expect(dialog.audio.value).toBeNull()
    expect(dialog.lyrics.value).toBeNull()
  })

  it('prevents a replacement with invalid audio or lyrics on a single track', async () => {
    store.performancesFor.mockReturnValue([])
    const dialog = useSongDeletion()
    dialog.request(song, 'replace')
    dialog.audio.value = new File([], 'empty.mp3')
    await dialog.confirm()
    expect(dialog.fileError.value).toContain('非空')
    dialog.audio.value = new File(['music'], 'voice.mp3')
    dialog.lyrics.value = new File(['words'], 'wrong.txt')
    await dialog.confirm()
    expect(dialog.fileError.value).toContain('LRC')
    expect(store.replaceAudio).not.toHaveBeenCalled()
    dialog.lyrics.value = null
    await dialog.confirm()
    expect(store.replaceAudio).toHaveBeenCalledWith(song.filename, song.filename, expect.any(File), null)
    expect(store.remove).not.toHaveBeenCalled()
  })

  it('drops attachments and late errors when the admin session ends mid-upload', async () => {
    store.performancesFor.mockReturnValue([])
    store.replaceAudio.mockRejectedValueOnce(new Error('early session'))
    const dialog = useSongDeletion()
    dialog.request(song, 'replace')
    dialog.audio.value = new File(['music'], 'voice.mp3')
    dialog.lyrics.value = new File(['lyrics'], 'song.lrc')
    const pending = dialog.confirm()
    expect(dialog.busy.value).toBe(true)
    dialog.open.value = false
    expect(dialog.audio.value).toBeNull()
    expect(dialog.lyrics.value).toBeNull()
    await pending
    expect(dialog.error.value).toBe('')
    expect(dialog.canConfirm.value).toBe(false)
  })

  it('keeps single-song confirmation simple and blocks resubmission while deleting', async () => {
    store.performancesFor.mockReturnValue([])
    const dialog = useSongDeletion()
    dialog.request(song)
    expect(dialog.multiple.value).toBe(false)
    expect(store.remove).not.toHaveBeenCalled()
    const pending = dialog.confirm()
    dialog.cancel()
    dialog.request({ ...song, filename: 'other.mp3' })
    expect(dialog.busy.value && dialog.open.value).toBe(true)
    await dialog.confirm()
    await pending
    expect(store.remove.mock.calls).toEqual([[song.filename]])
    expect(dialog.open.value).toBe(false)
  })

  it.each([
    [{ isAxiosError: true }, '未能确认删除结果'],
    [{ isAxiosError: true, response: { status: 403 } }, '重新登录'],
    [new Error('版本列表已变化'), '版本列表已变化'],
  ] as const)('shows the error and preserves the selection after %o', async (cause, message) => {
    store.remove.mockRejectedValueOnce(cause)
    const dialog = useSongDeletion()
    dialog.request(song)
    dialog.choice.value = 'b.mp3'
    await dialog.confirm()
    expect(dialog.open.value).toBe(true)
    expect(dialog.busy.value).toBe(false)
    expect(dialog.error.value).toContain(message)
    expect(dialog.selected.value?.filename).toBe('b.mp3')
    dialog.cancel()
    dialog.request(song)
    expect(dialog.error.value).toBe('')
  })
})
