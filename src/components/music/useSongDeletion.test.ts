import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Performance } from '@/lib/performances'
import { useSongDeletion } from './useSongDeletion'

const store = {
  performancesFor: vi.fn<() => Performance[]>(),
  remove: vi.fn(),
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

  it('protects both the built-in take and its lyrics provider but allows new uploads', async () => {
    store.performancesFor.mockReturnValue([{ ...cover, id: 'built-in', upload: undefined }, cover])
    const dialog = useSongDeletion()
    dialog.request(song)
    for (const id of ['built-in', song.filename, 'invalid']) {
      dialog.choice.value = id
      await dialog.confirm()
    }
    expect(store.remove).not.toHaveBeenCalled()
    dialog.choice.value = 'b.mp3'
    await dialog.confirm()
    expect(store.remove).toHaveBeenCalledWith('b.mp3', song.filename)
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
