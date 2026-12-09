---
name: demo-director
description: Automatically record polished product demo videos (MP4) and lightweight GitHub README GIFs with smooth cursor easing, auto-zoom, spotlights, and captions for any local web app.
---

# Demo-Director Agent Skill

Use this skill whenever the user asks to record a product demo video, create a `README.gif`, or generate a 9:16 vertical clip (Douyin / Xiaohongshu / TikTok / Reels) for a web app.

## Workflow
1. Ensure the target web app is running locally (e.g., `http://127.0.0.1:3000` or `http://127.0.0.1:4319`).
2. Inspect the page's key CSS selectors (buttons, inputs, KPI cards, charts) and author a concise `demo.json` (10–20 seconds total, 3–5 clear captions).
3. Record landscape (`README.gif` + `16:9 MP4`):
   ```bash
   npx github:glassboxlab/demo-director record demo.json --preset landscape --out ./assets
   ```
4. Optionally record vertical (`9:16 MP4` for Douyin / Xiaohongshu / Reels):
   ```bash
   npx github:glassboxlab/demo-director record demo.json --preset vertical --out ./assets-vertical
   ```
5. Embed the generated `*.gif` at the top of `README.md` right below the title and badges.
