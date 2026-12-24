# 给现有歌曲加一个歌手版本

播放列表仍以服务器返回的原始文件名为准。前端在 `src/lib/performances.ts` 登记额外录音。曲名相同的其他歌曲不会自动关联，重新上传原曲后要核对文件名。版本选择只保留到页面刷新。播放中换版本会沿用播放位置，暂停时换版本仍暂停。切换到另一首的版本会开始播放那首歌。

## 当前文件

《Eclipse》原曲的文件名是 `ECLIPSE_4a41e344.mp3`。日花版使用本地公告音色做离线人声转换，界面标记 AI 翻唱，原唱为 Aimer。没有实时推理或额外云端语音请求。

`public/assets/performances/` 下的 `nichika-stage.jpg` 是已有的舞台服头像，`eclipse-nichika-eb6d85d6500e.bin` 是 24 Hz 口型数据。完整 MP3 作为网站媒体单独存放，由 Git 忽略。线上发布后访客可直接访问这段音频。

换电脑后，先把存档的修复版 MP3 恢复到下方路径。也可在旧站仍有该版本时从线上恢复。用 PowerShell 在仓库根目录运行以下命令。

```powershell
$file = 'assets/performances/eclipse-nichika-eb6d85d6500e.mp3'
if (!(Test-Path -LiteralPath "public/$file")) {
  Invoke-WebRequest -Uri "https://tonks.top/$file" -OutFile "public/$file"
}
if ((Get-FileHash -LiteralPath "public/$file" -Algorithm SHA256).Hash -ne 'eb6d85d6500e242edecf56b4fa1586c22385d2e7b4b2413950a99549be5a087b') {
  throw '录音版本不匹配'
}
```

## 更新和自测

1. 对齐原曲起点、速度和结尾，保持 LRC 时间轴一致。从新版本的独立人声生成口型，按后端 `mouth_track.envelope` 处理 12 kHz 双声道 16 位小端 PCM，使用每秒 24 个无符号字节。
2. MP3 文件名以短横线和内容 SHA-256 前 12 个小写十六进制字符结尾，口型文件使用同一版本号。媒体文件扩展名统一用小写。封面内容变更也要换文件名，并在 `.gitignore` 放行新封面。在目录表填写完整的站内路径，保持字面量以便发布检查。
3. 用 `pnpm dev` 检查首次打开、播放中切换、暂停拖动、切回原唱和封面。只有当前桌宠为日花、曲库有可用版本且空闲时才会主动邀请。每次页面访问最多一次。
4. 运行 `pnpm test`、`pnpm test:deploy`。常规 CI 允许缺少完整 MP3，仍会检查封面、口型和已存在的音频。正式 `pnpm ship` 会在连接服务器前检查所引用的录音及其版本，上传资源并校验后再更新页面。该媒体目录只会上传登记过的资源。旧站已发布的文件仍会保留。
