# 欢迎公告配音

本目录中的 13 段日语音频均为 **AI 合成语音**，仅用于 Tonks 个人主页桌面端首次访问时的欢迎公告、站点引导和天气分支。台词由本站编写。本功能为非官方作品，音频不代表角色权利方或声优的参与或认可。

`.mp3` 是处理后的单声道播放文件，片头保留约 350 毫秒静音，用于给音频输出设备留出启动时间。同名 `.bin` 是根据实际播放文件生成的口型数据，每秒 24 帧，每帧 1 字节。预先生成的语音由本站提供，播放不需要合成服务或 API 密钥。

## 本地试听

`pnpm dev` 默认在桌面端首次访问时启用配音。已经看过公告时，可以使用以下开发地址复看，不会重置已读状态。

- [有声预览](http://localhost:5173/?welcome=1&voice=1)
- [无声对照](http://localhost:5173/?welcome=1&voice=0)

`pnpm build` 和 `pnpm ship` 默认使用已提交的文件。构建时按内容为 MP3 命名，口型数据放在按需加载的语音模块内。设定 `VITE_WELCOME_VOICE=false` 可以禁用配音并让构建跳过音频打包。

## 修改配音

1. 在 `src/components/layout/welcome/lines.ts` 中核对台词和分支。天气分支由 `weather.ts` 决定。新增音频时将文件名（不带扩展名）加入 `cues.json`。
2. 将新原始录音放入 Git 忽略的 `.tmp/welcome-voice/`。安装 FFmpeg 或设置 `FFMPEG` 为可执行文件路径。
3. 在仓库根目录运行 `node scripts/prepare-welcome-voice.mjs hello tour` 即可更新指定片段。不传片段名会处理整个清单。
4. 试听并检查口型。更换 `tour` 时同时核对 `WelcomeDialog.vue` 中的头像与手势按钮提示时间。将处理后的 MP3 与同名口型文件一起提交，保留原始录音和服务凭据在本机。
