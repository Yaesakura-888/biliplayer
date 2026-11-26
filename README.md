# 哔哩播放器 BiliPlayer

一个 Windows / Electron 桌面播放器：登录自己的 B 站账号，把收藏夹导入成歌单，也可以搜索 B 站视频加入歌单；同一首内容可以「只听声音」当音乐放，也可以切到「看视频」。

> 非官方项目，与哔哩哔哩、网易云音乐没有关联。请只用于个人学习和自用，不要用它分发受版权保护的音视频。

本项目按 **AGPL-3.0** 开源，包含 Folia 动态歌词运行时。详见 [LICENSE](./LICENSE) 与 [FOLIA-PROVENANCE.md](./FOLIA-PROVENANCE.md)。

## 功能

- B 站扫码登录、收藏夹（创建 / 订阅）浏览、整夹导入歌单
- B 站视频搜索、UP 主投稿页、评论 / 楼中楼
- 歌单新建 / 重命名 / 删除 / 拖拽排序 / 移除单曲
- 纯听 / 看视频模式切换，保持播放进度
- 歌词匹配、逐行 / 逐字高亮、偏移校准、手动导入 / 导出
- 音效：EQ、动态、空间、混响、耳机校准等
- 一起听 / 一起看：房主本地 WebSocket，可选 cloudflared 公网隧道；一起看会同步视频播放、暂停、进度、模式、倍速、画质、弹幕、缓冲等待、控制申请和邀请深链；状态增量同步
- 网易云歌单导入、网易云歌词源
- 可选：动态歌词 MV（Folia / PV Tool / JIZURA 字面；JIZURA 引擎已内置，支持预设、换版、锁定、收藏、下一首预构建、全局追拍、分段 BPM、调性分析、目标 60 帧、低帧率自适应、无歌词提示、标题卡/真透明纯歌词/封面融合）

## 环境

- Windows 10/11
- Node.js 20+（开发）
- 依赖安装：`npm install`

## 开发运行

```bash
npm install
npm start          # Electron 开发模式
npm run start:web  # 纯网页模式，浏览器打开 http://127.0.0.1:8899
```

## 打包

```bash
npm run dist
```

输出到 `dist/BiliPlayer-win32-x64/`。打包脚本会把 `bin/` 作为额外资源复制；如果没有 `bin/cloudflared.exe`，一起听/一起看的公网隧道不可用，局域网 / Tailscale 仍然可用。

## 数据与隐私

- 登录 Cookie、歌单、缓存只保存在本机 `%APPDATA%\BiliPlayer`（网页模式在项目 `data/`）。
- 内嵌服务只监听 `127.0.0.1`，不对局域网开放。
- 仓库不包含任何 Cookie、账号数据、歌单数据或打包后的 exe。

## 第三方运行时

- **Folia 0.7.29**：随仓库包含，AGPL-3.0。来源、修改和构建说明见 [FOLIA-PROVENANCE.md](./FOLIA-PROVENANCE.md)。
- **PV Tool**：随仓库包含 `public/vendor/pvtool/`，Non-Commercial License；作者已允许使用，按许可证随非商业项目分发，详见 [PV-TOOL-PROVENANCE.md](./PV-TOOL-PROVENANCE.md)。
- **cloudflared**：仓库不包含 `bin/cloudflared.exe`，可从 Cloudflare 官方下载；没有它时，一起听/一起看的公网隧道不可用，局域网 / Tailscale 仍然可用。

## 目录

```text
electron/       Electron 主进程
src/            B 站 / 网易云客户端、本地服务、隧道
public/         前端页面（原生 HTML/CSS/JS）
scripts/        图标、打包、测试脚本
assets/         应用图标
server.js       本地 HTTP / 流代理
```

## 第三方与许可

- **BiliPlayer：AGPL-3.0**，见 [LICENSE](./LICENSE)。
- **Folia：AGPL-3.0**，随仓库包含；对应源码、tag/commit、补丁和构建方式见 [FOLIA-PROVENANCE.md](./FOLIA-PROVENANCE.md)。
- **JIZURA：MIT**，随仓库包含；来源、构建和字体说明见 [JIZURA-PROVENANCE.md](./JIZURA-PROVENANCE.md)。
- **jizura-sync：MIT**，歌词分段算法参考；见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
- **PV Tool：Non-Commercial License**，随仓库包含；作者已允许使用，按许可证随非商业项目分发，详见 [PV-TOOL-PROVENANCE.md](./PV-TOOL-PROVENANCE.md)。
- `NeteaseCloudMusicApi`、`ws`、Electron 等依赖遵循各自许可证。

详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
