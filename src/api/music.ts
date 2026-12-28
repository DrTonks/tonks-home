import { api } from './index'

export interface MusicFile {
  filename: string
  title: string
  artist: string
  versionOf?: string
  recordingId?: string
  isAiCover?: boolean
  durationSeconds?: number | null
  hasLyrics?: boolean
  lyricsVersion?: string
  hasLipSync?: boolean
  lipSyncVersion?: string | null
  hasCover?: boolean
  coverUrl?: string | null
  coverVersion?: number | null
}

export interface MusicListResponse {
  success: boolean
  music: MusicFile[]
}

/** 获取音乐列表 */
export function getMusicList() {
  return api.get<MusicListResponse>('/music/list').then((r) => r.data)
}

/** 上传音乐（管理员）；可选一并上传 LRC 或 SRT 歌词，无则为纯音乐 */
export function uploadMusic(file: File, title?: string, artist?: string, lyrics?: File | null, cover?: File | null, isAiCover = false, versionOf = '') {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('title', title || file.name.replace(/\.[^.]+$/, ''))
  formData.append('artist', artist || 'Unknown')
  formData.append('isAiCover', String(isAiCover))
  if (versionOf) formData.append('versionOf', versionOf)
  if (lyrics) formData.append('lyrics', lyrics)
  if (cover) formData.append('cover', cover)
  return api
    .post('/music/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data)
}

/** 为存量歌曲新增或替换封面（管理员） */
export function uploadMusicCover(filename: string, cover: File) {
  const formData = new FormData()
  formData.append('filename', filename)
  formData.append('cover', cover)
  return api
    .post('/music/cover/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data)
}

/** 独立端点，旧服务器不会把替换误当成新增。 */
export function replaceMusicAudio(filename: string, groupFilename: string, file: File, lyrics?: File | null) {
  const form = new FormData()
  form.append('filename', filename)
  form.append('groupFilename', groupFilename)
  form.append('file', file)
  if (lyrics) form.append('lyrics', lyrics)
  return api.post<MusicListResponse & { code?: string; replaced: string; filename: string }>(
    '/music/replace', form, { timeout: 120000, headers: { 'Content-Type': 'multipart/form-data' } },
  ).then(r => r.data)
}

/** 封面与音频一样保留 /music 前缀，由 Vite/生产代理转发。 */
export function getMusicCoverUrl(filename: string): string {
  return `/music/cover/${encodeURIComponent(filename)}`
}

/** 获取 LRC 歌词纯文本；无歌词时后端返回 not found，这里兜底成空串 */
export function getLyrics(filename: string, signal?: AbortSignal, version?: string, performance = false): Promise<string> {
  return api
    .get(`/music/lyrics/${encodeURIComponent(filename)}`, {
      responseType: 'text', signal, params: version ? { v: version, ...(performance && { performance: 1 }) } : undefined,
    })
    .then((r) => (typeof r.data === 'string' ? r.data : ''))
    .catch(() => '')
}

/** 多版本删除须同时指定所见分组，防止列表过期时误删。 */
export function deleteMusic(filename: string, groupFilename?: string) {
  return api.post<{ success: boolean; code?: string; deleted?: string; promoted?: string | null }>(
    '/music/delete', groupFilename ? { filename, groupFilename } : { filename, single: true },
  ).then((r) => r.data)
}

/** 调整播放顺序（管理员）：传完整的 filename 顺序数组 */
export function reorderMusic(order: string[]) {
  return api.post('/music/reorder', { order }).then((r) => r.data)
}

/** 拼接流媒体 URL
 *  dev 和 prod 都走相对路径 /music/，由 vite proxy / Apache ProxyPass 转发
 */
export function getMusicStreamUrl(filename: string): string {
  return `/music/${encodeURIComponent(filename)}`
}
