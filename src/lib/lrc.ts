/**
 * LRC 歌词解析 + 当前行匹配。
 * 支持：多时间标签一行、毫秒 1~3 位、[mm:ss.xxx] 或 [mm:ss:xxx]；
 * 合并同时间戳（差 <50ms）的相邻行为双语 texts:[原文, 译文?]；
 * 忽略 [ti:]/[ar:] 等元数据行。
 */
export interface LyricLine {
  time: number // 秒
  end?: number // 结束时间不含该时刻。休止、SRT 或分声部歌词可提供。
  texts: string[] // [原文, 译文?]
}

const TIME_TAG = /\[(\d{1,4}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g

export function parseLRC(raw: string): LyricLine[] {
  if (!raw) return []
  // SRT is normalized on upload. Its timestamps are exact (including rests).
  const timed = /^\uFEFF?\[tonks-srt:1\](?:\r?\n|$)/.test(raw)
  const entries: { time: number; text: string }[] = []

  for (const line of raw.split(/\r?\n/)) {
    TIME_TAG.lastIndex = 0
    const text = line.replace(TIME_TAG, '').trim()
    const tags: number[] = []
    let m: RegExpExecArray | null
    while ((m = TIME_TAG.exec(line)) !== null) {
      const min = parseInt(m[1], 10)
      const sec = parseInt(m[2], 10)
      const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0
      tags.push(min * 60 + sec + ms / 1000)
    }
    if (!tags.length) continue // 无时间标签（元数据/空行）
    for (const t of tags) entries.push({ time: t, text })
  }

  entries.sort((a, b) => a.time - b.time)

  // 合并同时间戳相邻行为双语
  const merged: LyricLine[] = []
  for (const e of entries) {
    const last = merged[merged.length - 1]
    // A short rest is meaningful even if it is under the LRC translation tolerance.
    if (last && (last.time === e.time ||
        (!timed && last.texts.length && e.text && e.time - last.time < 0.05))) {
      if (e.text) last.texts.push(e.text)
    } else {
      merged.push({ time: e.time, texts: e.text ? [e.text] : [] })
    }
  }
  // A bare timestamp closes the preceding line. Keep the cutoff when removing
  // empty rows so the singer, interlude detection and phone agree on the gap.
  for (let i = 0; i + 1 < merged.length; i++) {
    const next = merged[i + 1]!
    if (timed || !next.texts.length) merged[i]!.end = next.time
  }
  return merged.filter(line => line.texts.length)
}

export const LYRIC_HOLD_SECONDS = 7 // 无明确结束时间的普通歌词最多展示 7 秒。

/**
 * 按播放进度取当前应显示的歌词行。没有当前歌词时，可能是休止、间奏或其他歌手的独唱。
 */
export function currentLyric(lyrics: LyricLine[], t: number): LyricLine | null {
  if (!lyrics.length) return null
  // 前奏：早于第一句
  if (t < lyrics[0].time) return null

  let idx = 0
  for (let i = 0; i < lyrics.length; i++) {
    if (lyrics[i].time <= t) idx = i
    else break
  }
  const cur = lyrics[idx]
  if (cur.end !== undefined) return t < cur.end ? cur : null
  return t - cur.time < LYRIC_HOLD_SECONDS ? cur : null
}
