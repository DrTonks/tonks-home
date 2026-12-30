# Tonks Home

一个可以展开、聆听和互动的个人主页。以中心头像为入口，把日历、设备状态、博客、音乐与桌宠放进同一个空间；桌面端展开环绕卡片，移动端使用纵向布局。

[访问主页](https://tonks.top/) · [交互实现笔记](docs/INTERACTIONS.md) · [项目地图](#项目地图) · [本地开发](#本地开发)

## 界面预览

![展开后的主页，含活动热力图、技术栈、日历、博客、音乐与普瑞赛斯](docs/screenshots/home-desktop.png)

### 第一次来，可以这样逛

1. **点击头像**展开主页。左边看近期活动、GitHub 贡献与日历，中间可以翻看博客、项目和时间线，右边是在线状态与唱片机。
2. **打开曲库**选一首歌。唱片、频谱和歌词会随播放进度变化，支持跟唱的桌宠也会加入。
3. **右键桌宠**切换像素版普瑞赛斯、Live2D 的 U 酱或七草日花。选择「今日天气」看各自的天气台词，切到日花还能打开衣橱、开启日常语音。三位角色使用同一套[天气码映射](src/data/weatherConditions.ts)。
4. **想聊一会儿**，可以找日花或普瑞赛斯开启限额文字聊天。视频电话只向管理员开放。桌宠的本地记忆可在菜单中查看、编辑或删除。

<details>
<summary>查看暗色主题和日花的右键菜单</summary>

![暗色主题下的星空、卡片和像素桌宠](docs/screenshots/home-dark.png)

<img src="docs/screenshots/pet-context-menu.png" width="430" alt="日花右键菜单中的衣橱、自由聊天、语音、天气和记忆入口">

</details>

<details>
<summary>彩蛋剧透 · 普瑞赛斯的另一个样子</summary>

![普瑞赛斯人形出现时的侧边对话气泡](docs/screenshots/priestess.webp)

在桌面端使用普瑞赛斯并展开主页，首次符合条件时有 10% 的机会在几秒内遇到她。错过了也可以多停留一会儿，空闲时还有机会。一个标签页内最多自动出现一次。

她通常会停留 2 到 5 分钟。试着点点工作证、播放音乐或右键叫她再留一会儿。相遇次数与这次陪伴的时间会影响台词。见过她之后，右键菜单会解锁「能再见你一次吗？」。

</details>

更多细节见[交互实现笔记](docs/INTERACTIONS.md)和[日花桌宠说明](src/components/layout/pet/NICHIKA.md)。

## 项目地图

这四个项目共同组成 Tonks 的个人站点与写作工具，各自保留独立仓库、依赖与发布流程。按需要克隆即可，无需额外的总仓库。

| 项目 | 职责 | 使用入口 |
| --- | --- | --- |
| [tonks-home](https://github.com/DrTonks/tonks-home) | 个人主页、状态卡片、音乐与桌宠交互 | [tonks.top](https://tonks.top/) |
| [tonks-blog](https://github.com/DrTonks/tonks-blog) | 文章、主题、静态构建与博客预览适配器 | [blog.tonks.top](https://blog.tonks.top/) |
| [tonks-home-backend](https://github.com/DrTonks/tonks-home-backend) | 状态、音乐、社区 API 与独立对话服务 | 源码目录常用名 `sleepy` |
| [tonks-obsidianEditor](https://github.com/DrTonks/tonks-obsidianEditor) | Obsidian 格式插入、表单与按需博客预览 | 安装到博客 `src/content/.obsidian/plugins/tonks-blog-tools/` |

```mermaid
flowchart LR
    O[Obsidian 插件] -->|编辑 Markdown| C[博客 src/content]
    B[tonks-blog] -->|配置、样式与预览适配器| O
    C -->|Astro 构建| W[blog.tonks.top]
    H[tonks-home] -->|Vite 构建| P[tonks.top]
    W -->|评论、点赞、统计 API| S[sleepy / tonks-home-backend]
    P -->|状态、音乐、互动 API| S
    P -->|文字聊天与管理员通话| D[nichika_call]
    S -.->|同仓库独立部署| D
```

博客可单独构建静态页面。动态互动需要后端。Obsidian 插件是可选的本地写作工具，不参与线上服务，也不要求启动 Astro。博客仓库的本地目录沿用 `blogExample`，与 GitHub 上的 `tonks-blog` 是同一个项目。

## 工程结构

| 目录 | 维护内容 |
| --- | --- |
| `src/views/`、`src/routes/` | 页面与路由 |
| `src/components/` | 卡片、桌宠及界面组件 |
| `src/composables/`、`src/stores/` | 可复用交互逻辑与共享状态 |
| `src/api/` | 后端接口与数据契约 |
| `src/config/`、`src/data/` | 配置与内容数据 |
| `src/styles/`、`public/` | 主题样式与公共素材 |
| `scripts/`、`tests/` | 构建检查、发布脚本与测试 |

Vue 3 + TypeScript + Vite；图表使用 ECharts，交互涉及 Three.js、Web Audio、PIXI / Live2D 与 MediaPipe。图表和手势等模块采用延迟或按需加载，具体产物以当前构建为准。

## 本地开发

```bash
git clone https://github.com/DrTonks/tonks-home.git
cd tonks-home
pnpm install --frozen-lockfile
pnpm dev
```

默认地址为 `http://localhost:5173`。需要真实动态数据时，先启动 sleepy，并在 `.env.local` 中设置开发代理：

```dotenv
VITE_API_TARGET=http://localhost:9010
VITE_ARTICLE_INDEX_TARGET=http://localhost:4321
```

`VITE_API_TARGET` 默认指向本地 9010 端口；文章索引默认从线上博客读取，联调本地博客时再设置第二项。`/api`、`/images`、`/music` 由 Vite 代理；后端未启动时，相关数据与互动不能完整使用。服务端密钥应保留在后端。

自由聊天和管理员通话使用独立的[对话服务](https://github.com/DrTonks/tonks-home-backend/tree/main/nichika_call)。在本机访问开发站点时，Vite 将 `/api/nichika/` 的 HTTP 和 WebSocket 请求单独转到 `127.0.0.1:9017`。只试用立绘、公告和日常配音时无需启动该服务。

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 本地热更新 |
| `pnpm test` | Vitest 回归测试 |
| `pnpm build` | TypeScript 检查与 Vite 构建 |
| `pnpm check:build` | 检查构建产物 |
| `pnpm preview` | 预览静态产物 |
| `pnpm test:deploy` | 发布脚本安全测试 |

## 静态资源与音频

- **仓库随附**桌宠立绘、服装和动作资源，以及日花的[公告配音](src/assets/welcome-voice/README.md)和[日常配音](src/assets/nichika-voice/lines.json)。公告默认静音，点击名字旁的扬声器后播放。日花在公告中使用 13 段由 Irodori-TTS 预先合成的语音。日常配音包含 173 条成品 MP3 和对应口型数据，播放时按句加载，无需部署语音合成服务。桌面端右键日花可开启日常语音，默认关闭，也可单独点气泡里的扬声器试听。
- **自行部署**时，音乐库、用户上传的图片及相关 API 由后端提供。只克隆前端仓库即可构建主页，无法直接获得线上曲库。完整混音文件（`public/assets/performances/*.mp3`）、原始参考音频、合成模型、私人试听文件和部署凭据均不随仓库分发。
- **发布到服务器**与推送 GitHub 是两个独立操作。构建生成的 `dist/` 不提交到 Git。发布脚本会核对资源并上传站点产物，页面引用的完整混音需在发布前自行备齐。

## 部署与维护

前端产物位于 `dist/`，API、音乐与图片服务由 sleepy 提供。生产环境需配置对应反向代理，包括独立对话服务的 WebSocket 升级。开发代理只在本地生效。跨站身份与评论功能还需要匹配域名、Cookie 和后端配置。

先运行 `pnpm build`、`pnpm check:build`，再用 `node scripts/deploy.js --dry-run` 核对上传清单。`pnpm run deploy` 与 `pnpm ship` 会执行发布操作。部署自己的实例前，应检查 `scripts/deploy.js`、站点资料、外部链接和代理目标，并使用自己的配置。

社区功能维护见 [Markdown 渲染](docs/community-markdown-operations.md)、[表情运维](docs/community-emojis-operations.md) 与 [置顶及表情](docs/community-pinning-and-emojis.md)。

## 素材致谢

普瑞赛斯素材来自 [claude-code-but-priestess](https://github.com/SVAH-X/claude-code-but-priestess)，U 酱模型来自 [原作者配布页面](https://www.bilibili.com/video/BV1z24y1j7CR/)。复用角色、音乐、图片、字体及模型前，请分别确认原作者的许可条件。

七草日花的欢迎公告、功能引导和[日常互动](src/components/layout/pet/NICHIKA.md)使用 **AI 合成的日语配音**。台词由本站编写，配音为非官方作品，不代表角色权利方或声优参与或认可。
