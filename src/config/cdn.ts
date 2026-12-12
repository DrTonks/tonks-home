/**
 * OSS/CDN 配置与回退逻辑
 *
 * 图片优先从 OSS CDN 加载（通过 img.tonks.top），
 * 当 CDN 不可达时自动回退到本地 /assets/ 路径。
 */

import { shallowReactive } from 'vue'

export const CDN_BASE = 'https://img.tonks.top/tonkstop'

/**
 * 本地路径 → CDN 路径映射表
 * 只包含已上传到 OSS 的文件。未在此表中的路径视为仅本地。
 * l3 和 d3 合并为同一张 CDN 图（l3-d3.webp），各自的本地回退路径不同。
 */
const LOCAL_TO_CDN: Record<string, string> = {
  // 亮色背景
  '/assets/lightbg/l1.png': `${CDN_BASE}/l1.webp`,
  '/assets/lightbg/l2.png': `${CDN_BASE}/l2.webp`,
  '/assets/lightbg/l3.png': `${CDN_BASE}/l3-d3.webp`, // 合并图
  '/assets/lightbg/l4.png': `${CDN_BASE}/l4.webp`,
  // 暗色背景
  '/assets/darkbg/d1.png': `${CDN_BASE}/d1.webp`,
  '/assets/darkbg/d2.png': `${CDN_BASE}/d2.webp`,
  '/assets/darkbg/d3.png': `${CDN_BASE}/l3-d3.webp`, // 合并图（同一文件）
  '/assets/darkbg/d4.png': `${CDN_BASE}/d4.webp`,
  // 头像
  '/assets/avatar.gif': `${CDN_BASE}/avatar.gif`,
}

// 亮暗第 3 张共用一个 CDN 地址，失败记录按 URL 共享，回退路径仍按主题分别处理。
const failedAssets = shallowReactive(new Set<string>())
const preloaded = new Set<string>()

export function markImageFailed(localPath: string) {
  const url = LOCAL_TO_CDN[localPath]
  if (url) failedAssets.add(url)
}

export function getImageUrl(localPath: string): string {
  const url = LOCAL_TO_CDN[localPath]
  return url && !failedAssets.has(url) ? url : localPath
}

export function wasPreloaded(localPath: string) {
  return preloaded.has(localPath)
}

/** 开屏和后续轮播共用。每个地址最多重试一次本地图，两次失败也要结束等待。 */
export function preloadSiteImage(localPath: string, done?: () => void) {
  const image = new Image()
  preloaded.add(localPath)
  const url = getImageUrl(localPath)
  function settle() {
    image.onload = image.onerror = null
    done?.()
  }
  image.onload = settle
  image.onerror = () => {
    if (url === localPath) return settle()
    image.onerror = settle
    markImageFailed(localPath)
    image.src = localPath
  }
  image.src = url
  return image
}
