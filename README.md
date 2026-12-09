# Demo-Director

**Open-source "Screen Studio" for AI agents — turn any web app into a smooth, auto-zoomed `README.gif` and `720p MP4` (16:9 or 9:16) with one JSON script.**

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![Playwright Powered](https://img.shields.io/badge/engine-Playwright-2ead33.svg)](package.json)
[![English / 中文](https://img.shields.io/badge/docs-中文-orange.svg)](README_CN.md)

> **Smooth vector cursor · Click ripples · Auto-zoom on clicks · Spotlight callouts · Glassmorphic captions · Palette-optimized README GIF + 9:16 social video**
> Stop re-recording your screen 12 times whenever your UI changes. Let your coding agent (Claude Code / Codex / Cursor) script and regenerate crisp product demos automatically.


<p align="center"><img src="assets/demo.gif" alt="Recorded with demo-director: smooth cursor, auto-zoom on click and captions over the context-xray dashboard" width="768"><br><sub>Recorded with demo-director from <a href="examples/context-xray.demo.json"><code>examples/context-xray.demo.json</code></a></sub></p>

---

## Quick Start (2 minutes)

```bash
git clone https://github.com/glassboxlab/demo-director.git
cd demo-director
npm install
npx playwright install chromium

# Create a starter demo script
node ./bin/demo-director.mjs init demo.json

# Record 16:9 README GIF + MP4
node ./bin/demo-director.mjs record demo.json --preset landscape

# Or record 9:16 vertical video for TikTok / Reels / Douyin / Xiaohongshu
node ./bin/demo-director.mjs record demo.json --preset vertical
```

Without cloning: `npx @glassboxlab/demo-director init demo.json`, then `npx @glassboxlab/demo-director record demo.json` (run `npx playwright install chromium` once first).

*The README GIF is kept under 8 MB (GitHub stops showing larger images): demo-director steps the width and frame rate down until it fits. `colorScheme` (`dark` / `light`) sets the page's preferred theme.*

*(Install `ffmpeg` via `brew install ffmpeg` for automatic MP4 + palette-optimized GIF export; otherwise `.webm` is saved directly.)*

## Declarative Script Format

```json
{
  "name": "context-xray-demo",
  "preset": "landscape",
  "fps": 12,
  "colorScheme": "dark",
  "steps": [
    { "action": "goto", "url": "http://127.0.0.1:4319", "delay": 900 },
    { "action": "caption", "text": "1. Spot 42% wasted MCP tokens instantly", "ms": 1300 },
    { "action": "spotlight", "selector": "#kpiGrid", "ms": 1400 },
    { "action": "clearSpotlight" },
    { "action": "click", "selector": ".ev-block", "zoom": 1.32, "ms": 1200 },
    { "action": "resetZoom", "ms": 600 }
  ]
}
```

## Why Demo-Director?

| Feature | Demo-Director | Screen Studio ($29/mo) | Manual OBS + CapCut |
| :--- | :---: | :---: | :---: |
| **Free & Open Source (MIT)** | ✅ | ❌ | ✅ |
| **Repeatable on Every UI Change** | ✅ | ❌ | ❌ |
| **AI Coding Agent Native (`SKILL.md`)** | ✅ | ❌ | ❌ |
| **Smooth Cursor + Auto-Zoom + Captions** | ✅ | ✅ | ⚠️ Manual |
| **One-Command 16:9 GIF + 9:16 Vertical MP4** | ✅ | ⚠️ Paid | ⚠️ Manual |

## Use as an Agent Skill

Drop [SKILL.md](SKILL.md) into `.claude/skills/demo-director/` or `.agents/skills/demo-director/`, then tell your agent: *"Record a 15-second README GIF for my app on localhost:3000."*

## License

MIT © GlassBox Lab — Built alongside **`context-xray`** and **`Easy Meeting Notes`**.
