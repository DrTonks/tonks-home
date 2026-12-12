# 主页性能和桌宠维护

## 日常使用

在原来的曲库界面上传音频即可。有演唱的歌曲同时选 LRC，与原先一样。后端给每首歌生成轨道，包括没有扩展名的旧文件。主页沿用“无歌词即纯音乐”的约定，只为有歌词且 U 酱正在演唱的歌曲请求轨道。没有轨道时歌词和播放仍可用。

- `/api/music/list` 的 `hasLipSync` 和 `lipSyncVersion` 表示就绪状态。轨道生成后，`/music/lipsync/<编码后的文件名>?v=<版本>` 返回二进制数据。不要从前端触发服务器解码。
- `src/lib/lip-sync.ts` 每秒采样 24 个单字节数值，按真实播放时钟插值。模型在 `beforeModelUpdate` 写入嘴部参数。采样率需要与后端 `sleepy_app/media/mouth_track.py` 一起维护。算法是人声强度近似。居中的乐器也可能引起开合，长间奏沿用原来的歌词时间规则。
- 暂停、切歌或卸载必须取消请求和重试。无版本的新上传有限重试，超时后仍可听歌。回填、版本升级及诊断见后端仓库 `docs/music-lipsync.md`。普通上传不用手动执行命令。
- 音频信号轮询由 HomeView 控制，桌宠只订阅。粒子按 id 回收，新增特效把动画时长和每项的延迟毫秒交给 usePetTasks。用 usePetPlacement 处理拖动和窗口变化。

## 验收

运行 `pnpm test`、`pnpm build`、`pnpm run check:build`。再用 `pnpm preview` 检查生产分包。接口联调可用 `pnpm dev` 配合本地 `VITE_API_TARGET`。开发服务器的模块数量不代表生产包体积。

1. 使用无缓存浏览器。在 390px 宽度下不应请求 Pixi、ECharts 或 MagicRings。桌面开屏会预热图表与光环，右键老普时预热 Pixi。Vite 升级后检查 `vite.config.ts` 中的 CommonJS 辅助模块分包是否仍然有效。
2. 亮暗主题各展开、收起一次。GitHub 统计和曲库列表首次挂载各一次。验证图表、背景轮播、音乐播放时的频谱。进入后台 12 秒左右后标题应恢复，后台定时器可能被浏览器推迟。
3. 1600px 缩到 960px，确认两只桌宠都可拖动。连续点击后等粒子播完，检查节点数归零。切换 U 酱时快速收起再展开，验证没有重复画布。播放有歌词的歌，验证快进、暂停、切歌和切回前台。
4. 壁纸 URL 由 `src/config/cdn.ts` 与 `backgroundImages.ts` 共同决定。替换时先核对 CDN、备用路径及两套主题的成对编号。当前版本不需要新的 WebP 文件。
