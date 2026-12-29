import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import searchPlugin from './scripts/search-artifacts.mjs'

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // 从环境变量读取后端地址，避免 IP 硬编码进公开仓库
  const apiTarget = process.env.VITE_API_TARGET || env.VITE_API_TARGET || 'http://localhost:9010'
  const articleIndexTarget = process.env.VITE_ARTICLE_INDEX_TARGET || env.VITE_ARTICLE_INDEX_TARGET || 'https://blog.tonks.top'

  // Keep the voice manifest out of the initial page. Only the lazy player imports it.
  const clips: Record<string, string> = {}
  const audio = new Map<string, Buffer>()
  // Like the tour, daily speech needs synchronous URLs for a user-initiated
  // play(). In dev use the source URL directly, without a module per MP3.
  const dailyClips: Record<string, string> = {}
  if (command === 'build') {
    const dir = new URL('./src/assets/nichika-voice/', import.meta.url)
    const lines: { id: string }[] = JSON.parse(readFileSync(new URL('lines.json', dir), 'utf8'))
    for (const { id } of lines) {
      const mp3 = readFileSync(new URL(id + '.mp3', dir))
      if (!mp3.length) throw new Error('Empty daily audio: ' + id)
      const hash = createHash('sha256').update(mp3).digest('hex').slice(0, 12)
      const file = 'assets/nichika-voice/' + id + '-' + hash + '.mp3'
      dailyClips[id] = '/' + file
      audio.set(file, mp3)
    }
  }
  if (command === 'build' && env.VITE_WELCOME_VOICE !== 'false') {
    const dir = new URL('./src/assets/welcome-voice/', import.meta.url)
    const cues: string[] = JSON.parse(readFileSync(new URL('cues.json', dir), 'utf8'))
    for (const cue of cues) {
      const mp3 = readFileSync(new URL(cue + '.mp3', dir))
      const track = readFileSync(new URL(cue + '.bin', dir))
      if (!mp3.length || !track.length) throw new Error('Incomplete welcome audio: ' + cue)
      const hash = createHash('sha256').update(mp3).digest('hex').slice(0, 12)
      const file = 'assets/welcome-voice/' + cue + '-' + hash + '.mp3'
      clips[cue + '.mp3'] = '/' + file
      clips[cue + '.bin'] = 'data:application/octet-stream;base64,' + track.toString('base64')
      audio.set(file, mp3)
    }
  }
  return {
    define: {
      'import.meta.env.NICHIKA_CLIPS': JSON.stringify(dailyClips),
      'import.meta.env.WELCOME_CLIPS': JSON.stringify(clips),
    },
    plugins: [vue(), searchPlugin(), {
      name: 'pet-recordings',
      apply: 'build',
      generateBundle() {
        for (const [fileName, source] of audio) this.emitFile({ type: 'asset', fileName, source })
      },
    }],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        // Apache provides this alias in production; keep article selection
        // available in pnpm dev too. Override with the local blog dev origin
        // when previewing unpublished articles/headings.
        '^/community/articles\\.json(?:\\?|$)': {
          target: articleIndexTarget,
          changeOrigin: true,
        },
        // Dedicated loopback service. Do not forward microphone traffic to the regular API.
        '/api/nichika/': {
          target: 'http://127.0.0.1:9017',
          ws: true,
          changeOrigin: false,
          bypass(req) {
            if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) return false
          },
          configure(proxy) {
            proxy.on('proxyReq', req => req.removeHeader('cookie'))
            proxy.on('proxyReqWs', req => req.removeHeader('cookie'))
          },
        },
        // 开发环境代理到 sleepy 后端
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
        // 图片接口（保留 /images 前缀）
        '/images': {
          target: apiTarget,
          changeOrigin: true,
        },
        // 音乐流接口（保留 /music 前缀）
        '/music': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            // A shared CJS interop helper otherwise pulls Pixi into every home visit.
            'shared-helpers': ['\0commonjsHelpers.js'],
            'vue-vendor': ['vue', 'vue-router', 'pinia'],
            'echarts-vendor': ['echarts', 'vue-echarts'],
            'mediapipe-vendor': ['@mediapipe/tasks-vision'],
            'pixi-vendor': ['pixi.js', 'pixi-live2d-display'],
          },
        },
      },
    },
  }
})
