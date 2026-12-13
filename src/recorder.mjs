import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { STUDIO_OVERLAY_SCRIPT, ZOOM_MS } from './overlay.mjs';
import { ScreencastCapture } from './capture.mjs';
import { exportMedia, gifWidthFor, hasFfmpeg, GIF_BUDGET_BYTES } from './exporter.mjs';
import { PRESETS, DEFAULT_HOLD, DEFAULT_TIMEOUT, displayPath, formatProblem, loadScript, resolveUrl, stepLocation, suggest } from './script.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class StepError extends Error {
  constructor(message, { step, index, screenshot } = {}) {
    super(message);
    this.name = 'StepError';
    this.step = step;
    this.index = index;
    this.screenshot = screenshot;
  }
}

/** One-line description of a step for logs and errors. */
export function describeStep(step) {
  const arg = step.selector ?? step.url ?? step.key ?? (step.text !== undefined ? JSON.stringify(step.text) : undefined) ?? (step.y !== undefined ? `${step.y}px` : undefined);
  return arg === undefined ? step.action : `${step.action} ${typeof arg === 'string' && arg.length > 60 ? arg.slice(0, 57) + '...' : arg}`;
}

function firstLine(err) {
  return String(err?.message || err).split('\n')[0].replace(/^(locator|page|elementHandle)\.\w+: /, '').trim();
}

/** After a selector times out, say why: no match at all (with near-miss ids/classes from the page), or a hidden match. */
async function explainSelectorFailure(page, selector, timeout) {
  let count = 0;
  try {
    count = await page.locator(selector).count();
  } catch (e) {
    return `invalid selector "${selector}": ${firstLine(e)}`;
  }
  if (count > 0) {
    return `"${selector}" matched ${count} element${count === 1 ? '' : 's'}, but the first one did not become visible within ${timeout} ms`;
  }
  let hint = '';
  try {
    const { ids, classes } = await page.evaluate(() => {
      const ids = new Set();
      const classes = new Set();
      for (const el of Array.from(document.querySelectorAll('[id], [class]')).slice(0, 5000)) {
        if (el.id) ids.add(el.id);
        for (const c of el.classList || []) if (!c.startsWith('dd-')) classes.add(c);
      }
      return { ids: [...ids], classes: [...classes] };
    });
    const ideas = [];
    for (const [, sigil, name] of selector.matchAll(/([#.])([A-Za-z_][\w-]*)/g)) {
      const pool = sigil === '#' ? ids : classes;
      if (pool.includes(name)) continue;
      const s = suggest(name, pool) || pool.find((p) => p.toLowerCase().replace(/[-_]/g, '') === name.toLowerCase().replace(/[-_]/g, ''));
      if (s) ideas.push(`${sigil}${s}`);
    }
    if (ideas.length) hint = `; the page has ${ideas.join(', ')}`;
  } catch {
    // the hint is optional
  }
  return `no element matches "${selector}" (waited ${timeout} ms)${hint}`;
}

/**
 * Record a demo script.
 * @param {string} scriptPath
 * @param {{ headed?: boolean, preset?: string, outDir?: string, name?: string, baseUrl?: string,
 *           gif?: boolean, mp4?: boolean, gifMaxMB?: number, dryRun?: boolean,
 *           log?: (line: string) => void }} options
 *   dryRun runs every step at full speed without recording, to check selectors quickly.
 */
export async function recordDemo(scriptPath, options = {}) {
  const loaded = loadScript(scriptPath);
  const { script } = loaded;
  const log = options.log || (() => {});
  const warnings = loaded.warnings.map((w) => formatProblem(w, loaded.file));
  for (const w of warnings) log(`warning: ${w}`);

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error('Playwright is required to record. Run `npm install` and `npx playwright install chromium` first.');
  }

  if (options.preset && !PRESETS[options.preset]) {
    throw new Error(`Unknown preset "${options.preset}". Use one of: ${Object.keys(PRESETS).join(', ')}.`);
  }
  const presetKey = options.preset || script.preset || 'landscape';
  const preset = PRESETS[presetKey];
  // An explicit --preset wins over width/height in the script.
  const width = options.preset ? preset.width : script.width || preset.width;
  const height = options.preset ? preset.height : script.height || preset.height;
  const outDir = path.resolve(options.outDir || script.outDir || './demo-output');
  const baseName = options.name || script.name || path.basename(scriptPath, '.json').replace(/\.demo$/, '') || 'demo';
  const baseUrl = options.baseUrl || script.baseUrl;
  const defaultTimeout = script.timeout ?? DEFAULT_TIMEOUT;
  const dryRun = Boolean(options.dryRun);
  const wait = dryRun ? () => Promise.resolve() : sleep;
  const useScreencast = !dryRun && hasFfmpeg();

  fs.mkdirSync(outDir, { recursive: true });
  const failureShot = path.join(outDir, `${baseName}.failure.png`);
  fs.rmSync(failureShot, { force: true });

  let launchErr;
  const browser = await playwright.chromium.launch({ headless: !options.headed }).catch((e) => { launchErr = e; });
  if (!browser) {
    const hint = /Executable doesn't exist|install/i.test(String(launchErr?.message)) ? ' Run `npx playwright install chromium` first.' : '';
    throw new Error(`Could not start Chromium: ${firstLine(launchErr)}.${hint}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-director-'));
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    bypassCSP: true, // the overlay injects a <style> element
    ...(script.colorScheme ? { colorScheme: script.colorScheme } : {}),
    // Without ffmpeg there is no screencast pipeline; fall back to Playwright's own (lower quality) recorder.
    ...(!dryRun && !useScreencast ? { recordVideo: { dir: outDir, size: { width, height } } } : {}),
  });
  await context.addInitScript(STUDIO_OVERLAY_SCRIPT);
  const page = await context.newPage();
  const video = page.video();

  // Overlay state lives here so it survives page navigations.
  const ui = { cursor: null, caption: '', frame: script.studioFrame !== false, showCursor: script.cursor !== false };
  const restore = () => page.evaluate((s) => window.__demoDirector?.restore(s), ui).catch(() => {});
  page.on('domcontentloaded', restore);
  const dd = async (fn, arg) => {
    await page.evaluate(STUDIO_OVERLAY_SCRIPT);
    await page.waitForFunction(() => Boolean(window.__demoDirector), null, { timeout: 5000 });
    return page.evaluate(fn, arg);
  };
  const glide = async (x, y) => {
    const ms = await dd(([x, y]) => window.__demoDirector.moveTo(x, y), [x, y]);
    ui.cursor = { x, y };
    await wait(ms + 60);
  };

  /** Wait for a visible target, scroll it into view if needed, and return its center once it stops moving. */
  const locate = async (selector, timeout) => {
    const loc = page.locator(selector).first();
    await loc.waitFor({ state: 'visible', timeout });
    const deadline = Date.now() + 1500;
    let box = await loc.boundingBox();
    const vp = page.viewportSize();
    const offscreen = (b) => b && (b.y + b.height / 2 < 0 || b.y + b.height / 2 > vp.height || b.x + b.width / 2 < 0 || b.x + b.width / 2 > vp.width);
    if (offscreen(box)) {
      await loc.evaluate((el, smooth) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: smooth ? 'smooth' : 'auto' }), !dryRun);
      await waitForScrollToSettle();
      box = await loc.boundingBox();
    }
    // wait out entrance animations so the cursor lands where the element ends up
    for (;;) {
      await sleep(dryRun ? 0 : 60);
      const next = await loc.boundingBox();
      const same = box && next && Math.abs(next.x - box.x) < 1 && Math.abs(next.y - box.y) < 1 && Math.abs(next.width - box.width) < 1;
      box = next;
      if (same || Date.now() > deadline) break;
    }
    if (!box) throw new Error(`"${selector}" disappeared before it could be used`);
    return { loc, box, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const waitForScrollToSettle = async () => {
    let last = null;
    for (let k = 0; k < 30; k++) {
      const now = await page.evaluate(() => `${scrollX},${scrollY},${document.scrollingElement?.scrollTop}`);
      if (now === last) return;
      last = now;
      await sleep(80);
    }
  };
  const zoomScale = (z, fallback) => (z === true || z === undefined ? fallback : Number(z));

  const runStep = async (step, timeout) => {
    const hold = step.ms ?? DEFAULT_HOLD[step.action];
    switch (step.action) {
      case 'goto': {
        const url = resolveUrl(step.url, { baseUrl, dir: loaded.dir });
        await page.goto(url, { waitUntil: 'load', timeout: Math.max(timeout, 30000) });
        // best effort: apps that poll or stream never go fully idle
        await page.waitForLoadState('networkidle', { timeout: dryRun ? 1000 : 3000 }).catch(() => {});
        await dd((s) => window.__demoDirector.restore(s), ui);
        await wait(step.delay ?? hold);
        break;
      }
      case 'wait':
        await wait(hold);
        break;
      case 'waitFor': {
        const loc = step.selector ? page.locator(step.selector) : page.getByText(step.text);
        await loc.first().waitFor({ state: step.state || 'visible', timeout });
        await wait(hold);
        break;
      }
      case 'caption':
        ui.caption = step.text;
        await dd((t) => window.__demoDirector.setCaption(t), step.text);
        await wait(hold);
        break;
      case 'move':
      case 'hover': {
        const t = await locate(step.selector, timeout);
        await glide(t.x, t.y);
        await page.mouse.move(t.x, t.y); // real hover, so :hover styles and tooltips show
        await wait(hold);
        break;
      }
      case 'click':
      case 'type': {
        const t = await locate(step.selector, timeout);
        await glide(t.x, t.y);
        let aim = t;
        if (step.zoom) {
          aim = await dd(([x, y, s]) => window.__demoDirector.zoomTo(x, y, s), [t.x, t.y, zoomScale(step.zoom, step.action === 'click' ? 1.32 : 1.3)]);
          ui.cursor = aim;
          await wait(ZOOM_MS);
        }
        await dd(([x, y]) => { window.__demoDirector.press(true); window.__demoDirector.ripple(x, y); }, [aim.x, aim.y]);
        try {
          await t.loc.click({ timeout });
        } finally {
          await dd(() => window.__demoDirector.press(false)).catch(() => {});
        }
        if (step.action === 'type') {
          if (step.clear) {
            await page.keyboard.press('ControlOrMeta+A');
            await page.keyboard.press('Backspace');
          }
          await page.keyboard.type(step.text, { delay: dryRun ? 0 : step.delay ?? 45 });
        }
        await wait(hold);
        break;
      }
      case 'press': {
        if (step.selector) {
          const t = await locate(step.selector, timeout);
          await glide(t.x, t.y);
          await t.loc.press(step.key, { timeout });
        } else {
          await page.keyboard.press(step.key);
        }
        await wait(hold);
        break;
      }
      case 'scroll': {
        const smooth = dryRun ? 'auto' : 'smooth';
        if (step.selector) {
          const loc = page.locator(step.selector).first();
          await loc.waitFor({ state: 'visible', timeout });
          if (step.y === undefined) {
            await loc.evaluate((el, b) => el.scrollIntoView({ block: 'center', behavior: b }), smooth);
          } else {
            await loc.evaluate((el, [dy, b]) => el.scrollBy({ top: dy, behavior: b }), [step.y, smooth]);
          }
        } else {
          await page.evaluate(([dy, b]) => window.scrollBy({ top: dy, behavior: b }), [step.y ?? 320, smooth]);
        }
        await wait(hold);
        break;
      }
      case 'zoom': {
        const t = await locate(step.selector, timeout);
        const aim = await dd(([x, y, s]) => window.__demoDirector.zoomTo(x, y, s), [t.x, t.y, step.scale ?? 1.35]);
        if (ui.cursor) ui.cursor = aim;
        await wait(hold);
        break;
      }
      case 'resetZoom':
        await dd(() => window.__demoDirector.zoomTo(0, 0, 1));
        ui.cursor = await dd(() => window.__demoDirector.position());
        await wait(hold);
        break;
      case 'spotlight': {
        const t = await locate(step.selector, timeout);
        await dd((r) => window.__demoDirector.spotlightRect(r), t.box);
        await wait(hold);
        break;
      }
      case 'clearSpotlight':
        await dd(() => window.__demoDirector.spotlightRect(null));
        await wait(hold);
        break;
      default:
        throw new Error(`unknown action "${step.action}"`);
    }
  };

  let capture = null;
  let finished = false;
  const masterPath = path.join(tmpDir, `${baseName}.mkv`);
  const startCapture = async () => {
    if (!useScreencast || capture) return;
    capture = new ScreencastCapture(page, { outFile: masterPath, fps: 30 });
    await capture.start();
  };
  const onSignal = () => {
    capture?.kill();
    browser.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(130);
  };
  process.once('SIGINT', onSignal);

  const steps = script.steps;
  const skipped = [];
  const started = Date.now();
  let duration = 0;
  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      // Start capturing once the first page has loaded, so the video does not open on a blank frame.
      if (i > 0 || step.action !== 'goto') await startCapture();
      log(`[${String(i + 1).padStart(String(steps.length).length)}/${steps.length}] ${describeStep(step)}`);
      const timeout = step.timeout ?? defaultTimeout;
      const attempts = (step.retries ?? 0) + 1;
      for (let attempt = 1; ; attempt++) {
        try {
          await runStep(step, timeout);
          break;
        } catch (err) {
          let reason = firstLine(err);
          if (step.selector && /timeout|waiting for/i.test(String(err?.message))) {
            reason = await explainSelectorFailure(page, step.selector, timeout);
          } else if (step.action === 'waitFor' && step.text !== undefined && /timeout/i.test(String(err?.message))) {
            reason = `text ${JSON.stringify(step.text)} did not become ${step.state || 'visible'} within ${timeout} ms`;
          }
          if (attempt < attempts) {
            log(`    retry ${attempt}/${attempts - 1}: ${reason}`);
            await sleep(500);
            continue;
          }
          const where = `Step ${i + 1}/${steps.length} (${describeStep(step)}) at ${stepLocation(loaded, i)}`;
          if (step.optional) {
            const msg = `${where} skipped (optional): ${reason}`;
            log(`warning: ${msg}`);
            skipped.push(msg);
            break;
          }
          let screenshot = null;
          try {
            await page.screenshot({ path: failureShot });
            screenshot = failureShot;
          } catch {
            // the page may be gone
          }
          const pageUrl = page.url();
          throw new StepError(
            `${where} failed: ${reason}` +
              (pageUrl && pageUrl !== 'about:blank' ? `\n  Page: ${pageUrl}` : '') +
              (screenshot ? `\n  Screenshot of the page at that moment: ${displayPath(screenshot)}` : ''),
            { step, index: i, screenshot }
          );
        }
      }
    }
    await startCapture(); // a one-step script still records something
    finished = true;
  } finally {
    process.removeListener('SIGINT', onSignal);
    if (capture) {
      if (finished) {
        try {
          duration = await capture.stop();
        } catch (e) {
          finished = false;
          capture.kill();
          await context.close().catch(() => {});
          await browser.close().catch(() => {});
          fs.rmSync(tmpDir, { recursive: true, force: true });
          throw e;
        }
      } else {
        capture.kill();
      }
    }
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    if (!finished) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (video) {
        // A failed step leaves a half-recorded page@<hash>.webm behind; remove it.
        try { fs.unlinkSync(await video.path()); } catch { /* ignore */ }
      }
    }
  }

  const base = { warnings: [...warnings, ...skipped], elapsedMs: Date.now() - started };
  if (dryRun) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    return { ...base, dryRun: true, steps: steps.length };
  }

  const exportOpts = {
    gifWidth: gifWidthFor(width, height),
    fps: script.fps || 12,
    budget: (options.gifMaxMB ?? script.gifMaxMB) ? (options.gifMaxMB ?? script.gifMaxMB) * 1024 * 1024 : GIF_BUDGET_BYTES,
    gif: options.gif !== false,
    mp4: options.mp4 !== false,
  };
  try {
    if (useScreencast) {
      log(`Encoding ${[exportOpts.mp4 && 'MP4', exportOpts.gif && 'GIF'].filter(Boolean).join(' + ')}...`);
      const res = await exportMedia(masterPath, outDir, baseName, exportOpts);
      return { ...base, ...res, webmPath: null, duration, size: { width, height } };
    }
    // Fallback path (no ffmpeg): keep the Playwright .webm.
    const targetWebm = path.join(outDir, `${baseName}.webm`);
    fs.renameSync(await video.path(), targetWebm);
    const res = await exportMedia(targetWebm, outDir, baseName, exportOpts);
    return { ...base, ...res, size: { width, height } };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
