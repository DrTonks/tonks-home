# 给现有歌曲加一个歌手版本

播放列表仍以服务器返回的原始文件名为准。前端在 `src/lib/performances.ts` 登记额外录音。曲名相同的其他歌曲不会自动关联，重新上传原曲后要核对文件名。版本选择只保留到页面刷新。播放中换版本会沿用播放位置，暂停时换版本仍暂停。切换到另一首的版本会开始播放那首歌。

## 日花客串

在版本目录用 `id: 'nichika'` 登记日花的录音。桌面端播放有该版本的原唱时，日花从左侧出来邀请一次，约 7.5 秒后离开，邀请期间仍由常驻桌宠跟唱并显示歌词。选择日花版后由她演唱，暂停或选中未播放时等候 12 秒。换回原唱、翻唱播放失败回退或切到普通曲目时结束客串。已经选择日花作为桌宠时沿用常驻立绘。主页在歌手选项的提示中说明 AI 翻唱，唱片曲库仍显示 AI 标记。

出场文案和等待时长在 `src/components/layout/pet/useSongGuest.ts`。临时日花复用 Spine、口型和歌词，不启动聊天、通话或独立播放器。其他桌宠通过 `useResidentSinging.ts` 判断是否只播放音符。曲库打开时常驻日花的空闲邀请由 `useRecordInvitation.ts` 单独控制。

## 本地试听与公开发布

原始音源、分轨、数据集、模型和试听文件应放在网站仓库外的 `private-audio/` 目录中。单独导出的试听文件使用 `曲名.local-only.wav` 这样的命名。保留曲目来源与使用范围，AI 处理的试听文件标注「AI 音频实验 · 非官方 · 仅本机试听 · 请勿传播」。

Git 会忽略上述目录与带 `.local-only.` 标记的文件。若它们误入构建产物，发布检查会中止。不要将本地素材复制或链接到 `public/`，开发服务器可以直接提供该目录中的文件。忽略规则无法阻止手动上传，也不会撤回已发布的文件。

## 当前文件

《Eclipse》对应 `ECLIPSE_4a41e344.mp3`，原唱 Aimer。《小半》对应 `xiaoban_de7cfddb.mp3`，原唱陈粒。两个七草日花版本均为 Seed-VC 离线 AI 翻唱（新版 B），以《单车》AI 翻唱中的人声为音色参考。音高提取与音色转换分开处理，沿用各自原曲的时间轴和歌词。网页只显示一个日花选项，不需要再用管理页重复上传。

两个版本共用舞台封面 `nichika-stage.jpg`。同名的 24 Hz 口型文件与版本表一起进入 Git。MP3 在 Git 外维护，访客可以访问线上发布版。旧版音轨和口型保留供已打开的页面使用。

如果本地缺少 MP3，可在对应版本已经上线后从服务器恢复。以下命令只补齐缺失文件，部署前校验完整 SHA-256。

```powershell
$mixes = @{
'eclipse-nichika-8465867fa4fe.mp3' = '8465867fa4fe1ba5bdee3f6ace82e395545854267f622a964ab56cd17c4e90e2'
'xiaoban-nichika-156b5c25913f.mp3' = '156b5c25913f29a370a5916957662f0b7fc7a1e3a428a681336be2dffa8883de'
}
foreach ($name in $mixes.Keys) {
  $file = "assets/performances/$name"
  if (-not (Test-Path -LiteralPath "public/$file")) {
    Invoke-WebRequest "https://tonks.top/$file" -OutFile "public/$file"
  }
  if ((Get-FileHash -LiteralPath "public/$file" -Algorithm SHA256).Hash -ne $mixes[$name]) {
    throw "录音版本不匹配 $name"
  }
}
```

## 更新和自测

1. 对齐原曲起点、速度和结尾，保持 LRC 时间轴一致。从新版本的独立人声生成口型，按后端 `mouth_track.envelope` 处理 12 kHz 双声道 16 位小端 PCM，使用每秒 24 个无符号字节。
2. MP3 文件名以短横线和内容 SHA-256 前 12 个小写十六进制字符结尾，口型文件使用同一版本号。媒体文件扩展名统一用小写。封面内容变更也要换文件名，并在 `.gitignore` 放行新封面。在目录表填写完整的站内路径，保持字面量以便发布检查。
3. 用 `pnpm dev` 检查首次打开、播放中切换、暂停拖动、切回原唱和封面。分别检查常驻日花、普瑞赛斯和 U 酱，确保同屏只有一位演唱者。
4. 运行 `pnpm test`、`pnpm test:deploy`。常规 CI 允许缺少完整 MP3，仍会检查封面、口型和已存在的音频。正式 `pnpm ship` 会在连接服务器前检查所引用的录音及其版本，上传资源并校验后再更新页面。该媒体目录只会上传登记过的资源。旧站已发布的文件仍会保留。
