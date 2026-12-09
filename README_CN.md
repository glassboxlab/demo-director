# Demo-Director（AI 演示导演）

**开源版“AI Screen Studio”——写一份 JSON 脚本，让 AI 自动录制丝滑光标、点击自动缩放、聚光灯高亮、字幕，并一键导出 `README.gif` 与 9:16 竖屏演示视频（抖音/小红书/视频号）。**

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![English](https://img.shields.io/badge/docs-English-blue.svg)](README.md)

> **告别每次改完 UI 都要手动重录十遍！**
> 配合 Claude Code / Codex / Cursor 使用内置的 `SKILL.md`，直接把本地开发中的网页录成高质感产品演示。


<p align="center"><img src="assets/demo.gif" alt="用 demo-director 录制：丝滑光标、点击自动放大、字幕（录的是 context-xray 看板）" width="768"><br><sub>由 demo-director 根据 <a href="examples/context-xray.demo.json"><code>examples/context-xray.demo.json</code></a> 自动录制</sub></p>

---

## 2 分钟快速上手

```bash
git clone https://github.com/glassbox-lab/demo-director.git
cd demo-director
npm install
npx playwright install chromium

# 生成示例脚本
node ./bin/demo-director.mjs init demo.json

# 导出 16:9 横屏（适合 GitHub README / X / 知乎）
node ./bin/demo-director.mjs record demo.json --preset landscape

# 导出 9:16 竖屏（适合抖音 / 小红书 / 微信视频号）
node ./bin/demo-director.mjs record demo.json --preset vertical
```

*(本机安装 `ffmpeg` 后会自动输出高压缩调色板 GIF 与 H.264 MP4。)*

## 支持的导演指令

- `goto` / `wait` / `scroll`：打开页面、停顿、平滑滚动
- `caption`：底部毛玻璃解说字幕条
- `move` / `click` / `type`：贝塞尔曲线平滑移动矢量光标、点击波纹、可选 `zoom: 1.35` 自动放大特写
- `spotlight` / `clearSpotlight`：背景压暗，聚光灯高亮目标组件
- `zoom` / `resetZoom`：镜头推近与拉回

## 作为 Agent Skill 使用

将 [SKILL.md](SKILL.md) 放入 `.claude/skills/demo-director/` 或 `.agents/skills/demo-director/`，即可直接对 AI 说：“帮我把 `localhost:3000` 录一段 15 秒的产品演示 GIF 和竖屏视频”。

## 开源协议

MIT © GlassBox Lab（透明盒实验室）
