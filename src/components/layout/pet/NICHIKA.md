# 七草日花的桌宠与衣橱

日花使用站点内已有的 Spine 3.6 资源。角色与服装来自站长提供的素材，衣橱名称为本站展示名。本项目为非官方站点，仓库代码许可不涵盖第三方素材。运行库随附的许可见 [LICENSE](../../../../public/assets/welcome/LICENSE)。公告为 AI 合成配音，见[素材说明](../../../assets/welcome-voice/README.md)。

## 浏览器里的加载顺序

- 公告只加载默认校服。常驻日花由角色菜单选中，未选中时不加载她的衣橱。
- 右键打开衣橱，缩略图在列表中按滚动位置加载。点击款式才请求完整服装包。每次替换沿用同一个画布和渲染上下文，骨骼和纹理就绪后再释放旧纹理。
- 浏览器按来源维护 Cache Storage 中的 `tonks-nichika-v1`，其中只有访客选择过的服装。localStorage 的 `nichika_outfit` 只记录款式 ID。清空缓存、浏览器回收存储或服装更新后回到校服，不会自动补下载。无痕模式和不安全的 HTTP 局域网页面可能不提供持久缓存。
- 减少动态或省流量时先显示静态图。主动打开衣橱可加载模型。减少动态模式下不持续播放动作。
- 前台上限 60 fps。以 1.5 秒为观察窗口，持续低于 46 次浏览器绘制回调每秒时限制为 30 fps，连续两个窗口恢复到 55 以上再提高上限。后台停止渲染。动画进度使用实际经过的时间。

## 动作与验证

- 说话使用模型各表情自带的嘴部动作。录音只判断短暂停顿与说话结束。唱歌时嘴部骨骼的本地 X 轴控制张口高度，保留原图宽度。口型策略见 [mouthMotion.ts](../welcome/mouthMotion.ts)。
- 抬手姿势回到待机时，先读取当前动作的 relay 事件，走完对应的放手动作。直接混合到 wait 会使抬起和垂下两套袖子同时半透明。同步博客公告的渲染器时，从博客项目运行 `node scripts/sync-welcome-actor.mjs ../tonks-home`。
- 衣橱和桌面共用一块画布。打开后从原槽位移入试衣区，返回时重新测量槽位。中途关闭取当前渲染位置，减少动态效果时直接切换。
- 启动本地开发服务后运行 `node scripts/test-nichika-browser.mjs http://127.0.0.1:5173`。使用临时 Edge 和 Playwright，可用 PLAYWRIGHT_MODULE_PATH 指向本机 Playwright 的 index.mjs。

## 常驻表情与台词

- 日记和推荐沿用已有请求。后端仍返回 `lines.nichika`，可附带 `cues.nichika`。前端只接受 [nichikaExpression.ts](./nichikaExpression.ts) 中的情绪名、强度 1 或 2，以及日花自己的可选表情包 ID。旧缓存只有文字也能播放。
- 在 `moods` 中按强度配置姿势、说话嘴型和可选的面部动作。身体及袖子的衔接在轨道 0，嘴型在 1，表情在 2，临时视线在 3。唱歌沿用独立口型。不要把整套身体动作放进面部轨道。
- 三位桌宠的文字进度由 [useSpeechBubble.ts](./useSpeechBubble.ts) 的 `cursor` 控制。最后一个字显示后，文字留在屏幕上的时长为 2 秒加每个 Unicode 码点 250 毫秒。有图时再接 3 秒表情包。打断时取消余下内容。
- 日花先起表情，135 毫秒后开始打字，遇到断句停 190 毫秒。[nichikaLife.ts](./nichikaLife.ts) 的 `stageTap` 为合适的连戳台词选择语气转折。改变嘴型和眉眼时使用 `actor.expression`，不重新启动身体动作。闭眼说完后睁眼，表情包沿用最后的神态。
- 日记和推荐的可选字段 `cues.nichika.changes` 最多两条，每条用 `after` 给出唯一的分句末尾原文，含标点。前端只在生成的短评里匹配，另计推荐标题的长度，打出对应标点才换表情。缺失或无效时沿用初始神态。业务约定和完整示例见后端 `docs/diary-reactions.md`。
- 在 [nichikaLife.ts](./nichikaLife.ts) 的 `taps` 中配置戳戳反应。三个数字分别是单次、连戳中途和第四次的相对权重。跳过最近两种反应，同一类再次抽到时换一个动作组合。台词按同名分组放在 [nichika-lines.json](../../../data/nichika-lines.json)，每组至少写两句。表情包有独立冷却，未显示图片也能做表情。`anger1` 是叉腰姿势，睁眼与闭眼由独立的面部动作决定。
- 新增动作名时更新 `scripts/prepare-nichika-motions.mjs`，在主页仓库运行 `node scripts/prepare-nichika-motions.mjs ../blogExample/nichika`。检查缺失动作时的回退，勿把可选动作并入公告首屏。运行 `pnpm exec vitest run src/components/layout/pet/nichikaExpression.test.ts src/components/layout/pet/nichikaCues.test.ts`，再实际检查快速戳、翻页、切歌和换装。

## 日常 AI 语音与回访问候

- [日常语音](../../../assets/nichika-voice/lines.json)是本地 Irodori 合成的非官方日语短句。网站按中文字幕匹配录音，播放时才取对应的单声道 MP3。口型按录音时间每秒读取 24 次。台词有调整时同步更新字幕、日文、时长、口型和音频。原始参考和轻语试听不随网站分发。
- 共 173 条录音，包含 124 句日常、4 句回访、13 句提问、16 句固定回复和 16 句其他提示。展开提问后可以手动点播，开始输入、提交或关闭即停止。含姓名、城市和推荐内容的动态句不拼接配音。音乐、访客演出和通话优先，相关提示保留录音但不盖过音乐。构建时按内容哈希输出到 `assets/nichika-voice/`。
- [日语配音表情](./nichikaActing.ts)使用音频自己的毫秒时钟，重播时重置。仅字幕时在中文分句处变化一次。换表情不重启肢体动作。播放按钮随气泡显示，自动播放前留 2 秒，访客手动点播立即播放。播放结束后保留至少 2 秒重播时间。
- 所有衣装保留原始骨骼曲线、网格和图层顺序。载入立绘和补充动作时，将手臂、手和袖口短于 80 ms 的透明度变化及瞬切柔化至约 100 ms，相邻关键帧限制可用时长。衔接时机仍按原始动作计算。抬手以 0.86 倍速起步，末次换层后逐渐恢复原速，放手用 0.90 倍速。动作按类型混合 350、420 或 480 ms。打字前 600 ms 的短暂思考只改变表情和嘴型。切换时优先使用当前动作指定的 relay，短时间内重复请求同一姿势不会重新抬手。气泡只显示图标，按钮名称供悬停和读屏使用。
- 公告开声只影响本次公告。访客另行勾选或从常驻日花的右键菜单开启日常语音后，在当前站点本地保存 `nichika_daily_voice=on`。关闭会清除此项。未开启也可以点气泡里的扬声器听单句。浏览器拦截后本页暂停自动尝试，点播成功后恢复。
- 日花常驻且可见时，离开同一标签页满 30 秒再回来才有机会问候。等 650 毫秒，若访客正在操作、听歌或看弹窗就跳过，不补播。两次问候至少相隔 5 分钟。23 点至次日 6 点只选短问候并降低自动音量。单曲循环的感想只在第三遍起暂停后显示，手动点播才发声，不恢复音乐播放。
- 本地验证可运行 `pnpm exec vitest run src/components/layout/pet/useNichikaVoice.test.ts src/components/layout/pet/useNichikaStage.test.ts`。桌面上切换为常驻日花，右键开启语音，切走超过半分钟再回来。再试关声、单句点播、播放中开始输入或播放音乐。

## 按时间换装

未固定穿着时，按浏览器本地时间在 6、12、18、22 点选早晨、午后、傍晚或夜间服装。优先选缓存里符合主题的款式，12 月 24 日和 25 日优先圣诞装。未下载任何服装时穿校服。唱歌、通话、打开弹窗或拖动时等空闲再换。选中具体服饰即固定，想恢复时在衣橱里选自动模式。清除缓存后不会重新下载。

选款规则位于 [outfits.ts](./outfits.ts)，时段和调度位于 [useOutfitClock.ts](./useOutfitClock.ts)。调度使用下一次时段边界的单次定时器，回到前台时再校对。

## 维护服装

日常构建使用已提交的资源，无需安装打包工具或保留原始目录。新增服装时，在 [prepare-outfits.mjs](../../../../scripts/prepare-outfits.mjs) 的名称表添加对应目录 ID 和展示名，保留第一项默认校服。准备素材时使用 sharp 0.34.x，然后在主页仓库根目录运行以下命令。第二个路径用于从其他目录读取已安装的 sharp，也可以在本地可解析 sharp 时省略。

```powershell
node scripts/prepare-outfits.mjs <素材根目录> <sharp模块绝对路径>
pnpm exec vitest run src/components/layout/pet/outfits.test.ts
```

检查脚本报告的旧文件，确认不再引用后再清理。把生成清单 `src/data/nichika-outfits.json` 与 `public/assets/nichika/` 下新增文件一起提交。每个包由四字节小端压缩段长度、gzip 压缩的骨骼与图集 JSON、WebP 纹理组成，文件名取自内容摘要。打包脚本从默认校服提取需要保留的动作和过渡。若增加动作，也要更新默认资源。

## 管理员自由聊天和视频电话

先按 sleepy 仓库的 `nichika_call/README.md` 启动本机服务，再在主页运行 `pnpm dev`。使用 localhost 或 127.0.0.1 进入桌面版，登录管理员后切到日花或普瑞赛斯，右击打开「自由聊天」或「视频电话」，在拨号页点「预览来电」检查接听和拒接的布局。预览不消耗当天的主动来电次数，点击接听或拨打会开启真实付费会话。密钥只配置在后端。

普瑞赛斯来电先显示「接收到未知信号」，接听并收到服务端就绪消息后才出现立绘。主动拨出时从开始就显示她。桌面立绘留在原位并暂停物理动画，通话头像跟随扬声器播放的语音强度张嘴。口型不读取麦克风信号。管理员只在当前选中的桌宠处收到邀请，两人共用本机每天一次的来电记录和服务端额度。开发环境下普瑞赛斯的来电预览使用独立的 `signal` 问候。

来电日期和优先级由 [occasions.ts](./phone/occasions.ts) 控制。测试命令为 `pnpm exec vitest run src/components/layout/pet/phone src/components/layout/pet/usePriestessPhone.test.ts`，不会使用麦克风或调用付费 API。生产构建对管理员开启，设置 `VITE_NICHIKA_CONNECT=false` 可关掉入口。生产代理由后端 `pnpm ship --nichika` 安装。三位桌宠的管理员菜单都可查模型余额，语音和只读余额密钥分别配置在后端。

## 发布前检查

通过 `pnpm dev` 打开 `/?welcome=1` 试听，`/?welcome=1&voice=0` 对照无声版。切换日花，检查亮暗主题、切歌、换装、快速改选、断网失败、刷新恢复及切换角色。已有 AI 接口使用日花角色 ID `nichika`，开发时指向旧后端可用 `VITE_NICHIKA_AI=false` 暂时关闭。构建和部署仍走 `pnpm ship`。

在本机运行 `node scripts/test-priestess-browser.mjs http://127.0.0.1:5173` 和 `node scripts/test-nichika-browser.mjs http://127.0.0.1:5173` 可用 Edge 逐个验证两个角色。端口按本地 Vite 输出调整。两项检查使用模拟票据、WebSocket 和静音音轨。若项目外安装 Playwright，可将 `PLAYWRIGHT_MODULE_PATH` 指向其 `index.mjs`。公告预览在首页地址后加 `?welcome=1`，不会改动正式公告的版本号。
