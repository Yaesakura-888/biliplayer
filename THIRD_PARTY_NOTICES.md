# 第三方声明

本项目是非官方个人项目，与哔哩哔哩、网易云音乐、Folia、PV Tool 均无隶属关系。

## 随仓库包含

- **Folia 0.7.29** — AGPL-3.0。`public/vendor/folia/` 随仓库分发；对应源码、tag/commit、本地补丁和构建方式见 `FOLIA-PROVENANCE.md`。Folia 的许可证和版权声明保留在 `public/vendor/folia/licenses/` 与 `public/vendor/folia/NOTICE.txt`。
- **JIZURA v0.13.0** — MIT，Copyright (c) 2026 hakoniwa。`public/vendor/jizura/` 随仓库分发；许可证见 `public/vendor/jizura/LICENSE`，来源与集成说明见 `JIZURA-PROVENANCE.md`。显示字体 Dela Gothic One / Zen Old Mincho / IBM Plex Mono / Noto Sans JP / Noto Serif JP 已随 `public/fonts/jizura/` 分发（SIL OFL 1.1，许可证见 `public/fonts/jizura/licenses/`）；其余字体通过 Google Fonts 按需加载。
- **jizura-sync** — MIT，Copyright (c) 2026 Saqoosha。歌词分段/段落转换算法参考：https://github.com/Saqoosha/jizura-sync。
- **PV Tool** — Non-Commercial License。`public/vendor/pvtool/` 随仓库分发；作者已允许使用，按许可证随非商业项目分发。许可证见 `public/vendor/pvtool/LICENSE.txt`，许可与集成说明见 `PV-TOOL-PROVENANCE.md`。

## 不随仓库分发

- **cloudflared** — 仓库不包含 `bin/cloudflared.exe`，请从 Cloudflare 官方发布页下载。

## 依赖

- Electron — MIT
- NeteaseCloudMusicApi — MIT
- ws — MIT
- qrcode.js — 见 `public/vendor/qrcode.js` 文件头

## 内容

本项目不包含任何音视频、封面、歌词或用户账号数据。播放内容来自用户自己的 B 站 / 网易云账号，请遵守对应平台的服务条款与版权规定。
