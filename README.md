# Demo-Director

**Open-source "Screen Studio" for AI agents: product demos as code.** Write a short JSON script; demo-director drives your web app in Chromium with a smooth cursor, zoom on click, spotlights and captions, and exports a README GIF plus a 720p MP4 (16:9, 9:16 or 1:1). When the UI changes, edit the script (or let your coding agent do it) and record again.

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![npm](https://img.shields.io/npm/v/@glassboxlab/demo-director.svg)](https://www.npmjs.com/package/@glassboxlab/demo-director)
[![Playwright Powered](https://img.shields.io/badge/engine-Playwright-2ead33.svg)](package.json)
[![English / 中文](https://img.shields.io/badge/docs-中文-orange.svg)](README_CN.md)

<p align="center"><img src="assets/demo.gif" alt="Recorded with demo-director: smooth cursor, auto-zoom on click and captions over the context-xray dashboard" width="768"><br><sub>Recorded with demo-director from <a href="examples/context-xray.demo.json"><code>examples/context-xray.demo.json</code></a></sub></p>

## Quick start

Needs Node 18+ and [ffmpeg](https://ffmpeg.org/download.html) (`brew install ffmpeg` / `apt install ffmpeg`).

```bash
git clone https://github.com/glassboxlab/demo-director.git
cd demo-director
npm install
npx playwright install chromium

# Record the bundled sample app (a static page, no server needed)
node ./bin/demo-director.mjs record examples/quickstart.demo.json
# -> demo-output/quickstart.mp4 (1280x720, 30 fps) and demo-output/quickstart.gif
```

For your own app, start it, then:

```bash
npx @glassboxlab/demo-director init demo.json --url http://localhost:3000
npx @glassboxlab/demo-director check demo.json --live   # run every step at full speed, no recording
npx @glassboxlab/demo-director record demo.json          # 16:9 MP4 + README GIF
npx @glassboxlab/demo-director record demo.json --preset vertical --out demo-vertical   # 9:16
```

`init` writes a starter that only scrolls and shows captions, so it records on any page. Add `click`, `type` and `spotlight` steps for your UI from there.

## What you get

- **Sharp video.** Frames come straight from Chromium's compositor through the DevTools screencast (lossless PNG, up to 60 per second), are resampled to a steady 30 fps and encoded once to H.264. On a still frame, the Playwright recorder that v0.1 used measured 35.6 dB PSNR against a screenshot; the new capture is identical to it.
- **A GIF that fits a README.** Two-pass palette, only changed rectangles stored, repeated frames merged. Width and frame rate step down until the GIF is under the budget (8 MB by default, `--gif-max-mb` to change). The GIF above is 960 px at 15 fps and 5.1 MB; v0.1 had to drop the same script to 768 px at 10 fps to fit.
- **Camera moves that look deliberate.** The cursor glides along a slight arc, slower over longer distances. Zoom pans the target toward the center without showing past the page edge, and the cursor rides along with the content. Targets that are scrolled away are brought into view before the cursor moves.
- **Errors that say what to fix.** A bad script fails before the browser starts, with `file:line:col` for every problem and a suggestion for typos. A step that fails at run time names the step, its line and the reason (`no element matches "#deploi"; the page has #deploy`), and saves a screenshot of the page at that moment.
- **Fast iteration.** `check` validates in milliseconds; `check --live` runs the whole script headless at full speed (a few seconds for the 15-step quickstart). MP4 and GIF encode in parallel, and `--no-gif` / `--no-mp4` skip one.

| | Demo-Director | Screen Studio | Manual OBS + CapCut |
| :--- | :---: | :---: | :---: |
| **Free & open source (MIT)** | ✅ | ❌ | ✅ |
| **Repeatable on every UI change** | ✅ | ❌ | ❌ |
| **Coding-agent native (`SKILL.md`, JSON Schema)** | ✅ | ❌ | ❌ |
| **Smooth cursor + auto-zoom + captions** | ✅ | ✅ | ⚠️ Manual |
| **One command for 16:9 GIF + 9:16 MP4** | ✅ | ⚠️ Paid | ⚠️ Manual |

## Script format

A script is a JSON object with a `steps` array. Steps run in order; each holds for `ms` milliseconds afterwards (the default depends on the action). The [JSON Schema](schema/demo-script.schema.json) gives editors completion and lets agents check what they wrote: point `$schema` at it, or print it with `demo-director schema`.

```json
{
  "$schema": "https://unpkg.com/@glassboxlab/demo-director/schema/demo-script.schema.json",
  "name": "my-app",
  "preset": "landscape",
  "colorScheme": "dark",
  "steps": [
    { "action": "goto", "url": "http://localhost:3000", "delay": 800 },
    { "action": "caption", "text": "Add a task without leaving the keyboard" },
    { "action": "type", "selector": "#new-task", "text": "Record the demo", "zoom": true },
    { "action": "press", "key": "Enter" },
    { "action": "waitFor", "text": "Record the demo" },
    { "action": "resetZoom" },
    { "action": "spotlight", "selector": ".stats", "ms": 1400 },
    { "action": "clearSpotlight" },
    { "action": "click", "selector": "role=button[name=\"Deploy\"]", "zoom": 1.4, "ms": 1200 }
  ]
}
```

### Actions

| Action | Fields | Default hold (ms) | What it does |
| :--- | :--- | ---: | :--- |
| `goto` | `url`, `delay` | 500 | Open a page and wait for it to load. `url` is `http(s)://...`, a file next to the script (`./app/index.html`), or a `/path` joined to `baseUrl`. `delay` is the hold. |
| `wait` | | 1000 | Pause. |
| `waitFor` | `selector` or `text`, `state` | 0 | Wait until an element or some text is `visible` (default), `hidden`, `attached` or `detached`. |
| `caption` | `text` | 0 | Show a caption until the next one; `""` hides it. |
| `move`, `hover` | `selector` | 520 | Glide the cursor to an element and hover it, so `:hover` styles and tooltips show. |
| `click` | `selector`, `zoom` | 700 | Glide, optionally zoom in, click. `zoom: true` is 1.32x; a number from 1 to 4 sets the scale. |
| `type` | `selector`, `text`, `delay`, `zoom`, `clear` | 500 | Click a field and type key by key (`delay` ms per key, default 45). `clear: true` empties the field first. |
| `press` | `key`, `selector` | 400 | Press a key or chord (`Enter`, `Escape`, `Meta+K`), after focusing `selector` if given. |
| `scroll` | `y`, `selector` | 650 | Smooth-scroll the page by `y` px (default 320, negative scrolls up). With `selector`: scroll inside that element, or bring it into view when `y` is omitted. |
| `zoom` | `selector`, `scale` | 800 | Zoom toward an element (default 1.35x). |
| `resetZoom` | | 650 | Zoom back out. |
| `spotlight` | `selector` | 900 | Dim everything except one element. |
| `clearSpotlight` | | 350 | Remove the spotlight. |

Every step also accepts:

| Field | Meaning |
| :--- | :--- |
| `ms` | Hold time after the step, in milliseconds. |
| `timeout` | How long to wait for the target, in ms (default: the script's `timeout`, else 10000). |
| `retries` | Retry the whole step this many times if it fails (0 to 5, default 0). |
| `optional` | If the step still fails, log a warning and carry on. Handy for cookie banners and product tours. |
| `comment` | A note for people and agents; ignored. |

Selectors are [Playwright selectors](https://playwright.dev/docs/other-locators): CSS (`#save`, `.card:nth-child(2)`), `text=Save` or `role=button[name="Save"]`. The first match is used. Before acting on it, demo-director waits until the target is visible and has stopped moving.

### Top-level fields

| Field | Default | Meaning |
| :--- | :--- | :--- |
| `steps` | required | The steps. |
| `name` | script file name | Base name of the output files. |
| `preset` | `landscape` | `landscape` 1280x720, `vertical` 720x1280, `square` 960x960. |
| `width`, `height` | from the preset | Custom viewport size in CSS pixels. `--preset` on the command line overrides them. |
| `fps` | 12 | Maximum GIF frame rate (1 to 30). The MP4 is always 30 fps. |
| `gifMaxMB` | 8 | GIF size budget in MB. |
| `colorScheme` | the page's | `light` or `dark`. |
| `baseUrl` | | Prefix for `goto` URLs that start with `/`. `--base-url` overrides it, so one script can target a dev server and a preview deploy. |
| `timeout` | 10000 | Default wait for each selector, in ms. |
| `studioFrame` | `true` | The subtle border and vignette. |
| `cursor` | `true` | Draw the cursor. |
| `outDir` | `./demo-output` | Output directory. `--out` overrides it. |

Unknown fields produce a warning (with a did-you-mean) and are ignored, so older scripts keep working.

## Command line

```
demo-director init [demo.json] [--url <url>]   Create a starter script
demo-director check <demo.json> [--live]       Validate; --live also runs it in a browser, without recording
demo-director record <demo.json> [options]     Record and export MP4 + GIF
demo-director schema                           Print the JSON Schema

  --preset landscape|vertical|square   --out <dir>    --base-url <url>
  --gif-max-mb <n>                     --no-gif       --no-mp4
  --headed                             --quiet
```

Any error exits with code 1, so `check` works in CI and in agent loops. Without ffmpeg, `record` falls back to Playwright's own recorder and saves a `.webm`.

## Use it from a coding agent

Copy [SKILL.md](SKILL.md) into `.claude/skills/demo-director/` (or `.agents/skills/demo-director/`) and ask: *"Record a 15-second README GIF of my app on localhost:3000."* The skill has the agent read the page's selectors, write the script against the schema, run `check --live` until it passes, then record. When a later UI change breaks a selector, the error names the step and line and suggests near matches found on the page.

## How it works

1. **Validate.** [src/script.mjs](src/script.mjs) holds one table of actions and fields. It drives the validator, the JSON Schema and the source positions used in error messages.
2. **Drive.** Playwright opens Chromium at the preset size. An overlay ([src/overlay.mjs](src/overlay.mjs)) draws the cursor, ripples, captions and spotlight on `<html>`; zoom is a CSS transform on `<body>`, so the overlay stays crisp and in place. It is re-applied after every navigation.
3. **Capture.** [src/capture.mjs](src/capture.mjs) receives screencast frames with their paint timestamps, resamples them to 30 fps and pipes them to ffmpeg as a lossless master. Recording starts once the first page has loaded, so videos never open on a blank frame.
4. **Export.** [src/exporter.mjs](src/exporter.mjs) encodes the MP4 and the GIF from the master in parallel.

## Development

```bash
npm test          # unit tests, plus end-to-end recordings when Chromium and ffmpeg are installed
npm run schema    # regenerate schema/demo-script.schema.json after changing src/script.mjs
```

## License

MIT © GlassBox Lab. Built alongside **`context-xray`** and **`Easy Meeting Notes`**.
