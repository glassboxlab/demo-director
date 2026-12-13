# Demo-Director（AI 演示导演）

**开源版“AI Screen Studio”：把产品演示写成代码。** 写一份 JSON 脚本，demo-director 用 Chromium 驱动你的网页，录出丝滑光标、点击自动放大、聚光灯高亮和字幕，并导出 `README.gif` 与 720p MP4（16:9 横屏、9:16 竖屏或 1:1）。UI 改了，只要改脚本（或让编程 Agent 改）再录一遍。

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![English](https://img.shields.io/badge/docs-English-blue.svg)](README.md)

<p align="center"><img src="assets/demo.gif" alt="用 demo-director 录制：丝滑光标、点击自动放大、字幕（录的是 context-xray 看板）" width="768"><br><sub>由 demo-director 根据 <a href="examples/context-xray.demo.json"><code>examples/context-xray.demo.json</code></a> 自动录制</sub></p>

## 快速上手

需要 Node 18+ 和 [ffmpeg](https://ffmpeg.org/download.html)（`brew install ffmpeg` / `apt install ffmpeg`）。

```bash
git clone https://github.com/glassboxlab/demo-director.git
cd demo-director
npm install
npx playwright install chromium

# 录制自带的示例页面（静态 HTML，不需要启动服务）
node ./bin/demo-director.mjs record examples/quickstart.demo.json
# -> demo-output/quickstart.mp4（1280x720，30 fps）和 demo-output/quickstart.gif
```

录自己的应用（先把应用跑起来）：

```bash
npx @glassboxlab/demo-director init demo.json --url http://localhost:3000
npx @glassboxlab/demo-director check demo.json --live   # 全速跑一遍所有步骤，不录制，用来验证选择器
npx @glassboxlab/demo-director record demo.json          # 16:9 MP4 + README GIF
npx @glassboxlab/demo-director record demo.json --preset vertical --out demo-vertical   # 9:16 竖屏（抖音 / 小红书 / 视频号）
```

## 特点

- **画质清晰**：通过 DevTools screencast 直接拿 Chromium 合成器的无损 PNG 帧，按真实时间戳重采样成稳定的 30 fps，只编码一次 H.264。
- **GIF 适合放进 README**：两遍调色板、只存变化区域、合并重复帧；超出体积预算（默认 8 MB，`--gif-max-mb` 可改）时自动降宽度和帧率。上面的 GIF 为 960 px、15 fps、5.1 MB。
- **镜头自然**：光标沿轻微弧线移动，距离越远越慢；放大时把目标推向画面中央且不露出页面边缘，光标随内容一起移动；目标不在视口内时先平滑滚动过去。
- **报错直接告诉你改哪里**：脚本错误在启动浏览器前就报出，每条都带 `文件:行:列` 和拼写建议；运行时失败会指出第几步、哪一行、原因（如 `no element matches "#deploi"; the page has #deploy`），并保存当时页面截图。
- **迭代快**：`check` 毫秒级校验；`check --live` 无头全速跑完整个脚本；MP4 与 GIF 并行编码，`--no-gif` / `--no-mp4` 可跳过其一。

## 脚本格式

脚本是带 `steps` 数组的 JSON 对象，按顺序执行，每步执行后停留 `ms` 毫秒。[JSON Schema](schema/demo-script.schema.json) 可用于编辑器补全和 Agent 自检（`$schema` 指向它，或运行 `demo-director schema`）。完整字段表见 [README.md](README.md#script-format)。

| 指令 | 作用 |
| :--- | :--- |
| `goto` | 打开页面：`http(s)://...`、脚本旁边的文件（`./app/index.html`），或拼接 `baseUrl` 的 `/path` |
| `wait` / `waitFor` | 停顿 / 等待某元素（`selector`）或文字（`text`）出现、消失 |
| `caption` | 底部字幕条，`""` 隐藏 |
| `move` / `hover` | 光标平滑移动并悬停 |
| `click` | 移动、可选 `zoom` 放大、点击 |
| `type` / `press` | 逐字输入（`clear` 先清空）/ 按键或组合键（`Enter`、`Meta+K`） |
| `scroll` | 平滑滚动页面或某个容器，或把元素滚入视口 |
| `zoom` / `resetZoom` | 镜头推近与拉回 |
| `spotlight` / `clearSpotlight` | 压暗背景、高亮目标 |

每一步都支持 `ms`（停留时长）、`timeout`（等待目标的超时）、`retries`（失败重试次数）、`optional`（失败后跳过并警告，适合 cookie 弹窗）和 `comment`（备注）。未知字段只警告、不报错，旧脚本照常可用。

## 作为 Agent Skill 使用

将 [SKILL.md](SKILL.md) 放入 `.claude/skills/demo-director/` 或 `.agents/skills/demo-director/`，然后对 AI 说：“帮我把 `localhost:3000` 录一段 15 秒的产品演示 GIF 和竖屏视频”。Skill 会让 Agent 先读页面选择器、按 Schema 写脚本、用 `check --live` 跑通后再录制。

## 开源协议

MIT © GlassBox Lab（透明盒实验室）
