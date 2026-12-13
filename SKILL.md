---
name: demo-director
description: Record polished product demo videos (MP4) and GitHub README GIFs of a web app from a JSON script, with smooth cursor, auto-zoom, spotlights and captions. Use when the user asks for a README GIF, a product demo video, a 9:16 vertical clip, or to re-record a demo after a UI change.
---

# Demo-Director Agent Skill

Use this skill when the user asks to record a product demo, create a `README.gif`, make a 9:16 vertical clip (Douyin / Xiaohongshu / TikTok / Reels), or refresh an existing demo after the UI changed.

## Workflow

1. Make sure the app is running (e.g. `http://localhost:3000`). A static HTML file works too: `goto` accepts a path relative to the script.
2. Read the page's markup or source to pick stable selectors: ids, `data-*` attributes, or `role=button[name="Save"]`. Avoid generated class names.
3. Write `demo.json`. Start from `npx @glassboxlab/demo-director init demo.json --url <url>` or from the example below. Aim for 10 to 20 seconds and 3 to 5 captions. Set `"$schema"` so the file can be checked; `npx @glassboxlab/demo-director schema` prints the full format.
4. Validate, then dry-run in a browser (fast, nothing is recorded):
   ```bash
   npx @glassboxlab/demo-director check demo.json --live
   ```
   Errors look like `demo.json:12:5  steps[4] (click) ...` or `Step 5/12 (click #save) at demo.json:14 failed: no element matches "#save"; the page has #save-btn`. Fix that line and run again. A screenshot of the failing moment is saved as `<name>.failure.png` in the output directory.
5. Record:
   ```bash
   npx @glassboxlab/demo-director record demo.json --out ./assets                              # 16:9 MP4 + GIF
   npx @glassboxlab/demo-director record demo.json --preset vertical --out ./assets-vertical   # 9:16 MP4 + GIF
   ```
6. Look at the result before reporting success: extract a frame or two (`ffmpeg -ss 3 -i assets/<name>.mp4 -frames:v 1 frame.png`) and check that captions are readable and the zoomed target is in frame.
7. Embed the GIF at the top of `README.md`, below the title and badges. Keep it under 8 MB (the default budget).

## Example

```json
{
  "$schema": "https://unpkg.com/@glassboxlab/demo-director/schema/demo-script.schema.json",
  "name": "app-demo",
  "colorScheme": "dark",
  "steps": [
    { "action": "goto", "url": "http://localhost:3000", "delay": 800 },
    { "action": "caption", "text": "1. Everything your team ships, on one page", "ms": 1500 },
    { "action": "spotlight", "selector": "#stats", "ms": 1300 },
    { "action": "clearSpotlight" },
    { "action": "caption", "text": "2. Add a task from the keyboard" },
    { "action": "type", "selector": "#new-task", "text": "Record the demo", "zoom": true },
    { "action": "press", "key": "Enter" },
    { "action": "waitFor", "text": "Record the demo" },
    { "action": "resetZoom" },
    { "action": "click", "selector": ".cookie-banner button", "optional": true, "timeout": 1500 },
    { "action": "click", "selector": "#deploy", "zoom": 1.4, "ms": 1300 },
    { "action": "resetZoom" },
    { "action": "caption", "text": "npx my-app · MIT", "ms": 1500 }
  ]
}
```

## Tips

- Actions: `goto`, `wait`, `waitFor`, `caption`, `move`/`hover`, `click`, `type`, `press`, `scroll`, `zoom`, `resetZoom`, `spotlight`, `clearSpotlight`.
- Any step takes `ms` (hold afterwards), `timeout`, `retries`, `optional` and `comment`.
- After a step that changes the page, add `waitFor` on what should appear rather than a fixed `wait`.
- `--base-url http://localhost:5173` lets the same script (with `goto` URLs like `/settings`) target another server.
- When a re-record fails after a UI change, the error gives the step's line and near-miss selectors from the page; update only those steps.
