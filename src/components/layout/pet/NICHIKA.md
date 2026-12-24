# 七草日花的桌宠与衣橱

日花使用站点内已有的 Spine 3.6 资源。角色与服装来自站长提供的素材，衣橱名称为本站展示名。本项目为非官方站点，仓库代码许可不涵盖第三方素材。运行库随附的许可见 [LICENSE](../../../../public/assets/welcome/LICENSE)。公告为 AI 合成配音，见[素材说明](../../../assets/welcome-voice/README.md)。

## 浏览器里的加载顺序

- 公告只加载默认校服。常驻日花由角色菜单选中，未选中时不加载她的衣橱。
- 右键打开衣橱，缩略图在列表中按滚动位置加载。点击款式才请求完整服装包。每次替换沿用同一个画布和渲染上下文，骨骼和纹理就绪后再释放旧纹理。
- 浏览器按来源维护 Cache Storage 中的 `tonks-nichika-v1`，其中只有访客选择过的服装。localStorage 的 `nichika_outfit` 只记录款式 ID。清空缓存、浏览器回收存储或服装更新后回到校服，不会自动补下载。无痕模式和不安全的 HTTP 局域网页面可能不提供持久缓存。
- 减少动态或省流量时先显示静态图。主动打开衣橱可加载模型。减少动态模式下不持续播放动作。
- 前台上限 60 fps。以 1.5 秒为观察窗口，持续低于 46 次浏览器绘制回调每秒时限制为 30 fps，连续两个窗口恢复到 55 以上再提高上限。后台停止渲染。动画进度使用实际经过的时间。

## 维护服装

日常构建使用已提交的资源，无需安装打包工具或保留原始目录。新增服装时，在 [prepare-outfits.mjs](../../../../scripts/prepare-outfits.mjs) 的名称表添加对应目录 ID 和展示名，保留第一项默认校服。准备素材时使用 sharp 0.34.x，然后在主页仓库根目录运行以下命令。第二个路径用于从其他目录读取已安装的 sharp，也可以在本地可解析 sharp 时省略。

```powershell
node scripts/prepare-outfits.mjs <素材根目录> <sharp模块绝对路径>
pnpm exec vitest run src/components/layout/pet/outfits.test.ts
```

检查脚本报告的旧文件，确认不再引用后再清理。把生成清单 `src/data/nichika-outfits.json` 与 `public/assets/nichika/` 下新增文件一起提交。每个包由四字节小端压缩段长度、gzip 压缩的骨骼与图集 JSON、WebP 纹理组成，文件名取自内容摘要。打包脚本从默认校服提取需要保留的动作和过渡。若增加动作，也要更新默认资源。

## 发布前检查

通过 `pnpm dev` 打开 `/?welcome=1` 试听，`/?welcome=1&voice=0` 对照无声版。切换日花，检查亮暗主题、切歌、换装、快速改选、断网失败、刷新恢复及切换角色。已有 AI 接口使用日花角色 ID `nichika`，开发时指向旧后端可用 `VITE_NICHIKA_AI=false` 暂时关闭。构建和部署仍走 `pnpm ship`。
