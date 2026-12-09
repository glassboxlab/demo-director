import fs from 'node:fs';
import path from 'node:path';
import { STUDIO_OVERLAY_SCRIPT } from './overlay.mjs';
import { PRESETS, validateScript, exportMedia } from './exporter.mjs';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getTargetCenter(page, selector) {
  const loc = page.locator(selector).first();
  await loc.waitFor({ state: 'visible', timeout: 10000 });
  const box = await loc.boundingBox();
  if (!box) throw new Error(`Could not find bounding box for selector: ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

export async function recordDemo(scriptPath, options = {}) {
  const raw = fs.readFileSync(scriptPath, 'utf8');
  const script = JSON.parse(raw);
  validateScript(script);

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error(
      'Playwright is required to record. Run `npm install` and `npx playwright install chromium` first.'
    );
  }

  const presetKey = options.preset || script.preset || 'landscape';
  const preset = PRESETS[presetKey] || PRESETS.landscape;
  const width = script.width || preset.width;
  const height = script.height || preset.height;
  const outDir = path.resolve(options.outDir || script.outDir || './demo-output');
  const baseName = options.name || script.name || path.basename(scriptPath, '.json');

  fs.mkdirSync(outDir, { recursive: true });

  const browser = await playwright.chromium.launch({ headless: !options.headed });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    ...(script.colorScheme ? { colorScheme: script.colorScheme } : {}),
    recordVideo: { dir: outDir, size: { width, height } },
  });

  const page = await context.newPage();
  const video = page.video();

  const ensureOverlay = async () => {
    await page.evaluate(STUDIO_OVERLAY_SCRIPT);
    if (script.studioFrame !== false) {
      await page.evaluate(() => window.__demoDirector.setFrame(true));
    }
  };

  let finished = false;
  try {
    for (const step of script.steps) {
      switch (step.action) {
        case 'goto': {
          await page.goto(step.url, { waitUntil: 'networkidle' });
          await ensureOverlay();
          await sleep(step.delay ?? 500);
          break;
        }
        case 'wait': {
          await sleep(step.ms ?? 1000);
          break;
        }
        case 'caption': {
          await ensureOverlay();
          await page.evaluate((txt) => window.__demoDirector.setCaption(txt), step.text || '');
          if (step.ms) await sleep(step.ms);
          break;
        }
        case 'move': {
          await ensureOverlay();
          const { x, y } = await getTargetCenter(page, step.selector);
          await page.evaluate(([cx, cy]) => window.__demoDirector.moveTo(cx, cy), [x, y]);
          await sleep(step.ms ?? 520);
          break;
        }
        case 'click': {
          await ensureOverlay();
          const { x, y } = await getTargetCenter(page, step.selector);
          await page.evaluate(([cx, cy]) => window.__demoDirector.moveTo(cx, cy), [x, y]);
          await sleep(460);
          if (step.zoom) {
            await page.evaluate(
              ([cx, cy, sc]) => window.__demoDirector.zoomTo(cx, cy, sc),
              [x, y, Number(step.zoom) || 1.32]
            );
            await sleep(360);
          }
          await page.evaluate(([cx, cy]) => window.__demoDirector.ripple(cx, cy), [x, y]);
          await page.locator(step.selector).first().click();
          await sleep(step.ms ?? 700);
          break;
        }
        case 'type': {
          await ensureOverlay();
          const { x, y } = await getTargetCenter(page, step.selector);
          await page.evaluate(([cx, cy]) => window.__demoDirector.moveTo(cx, cy), [x, y]);
          await sleep(420);
          if (step.zoom) {
            await page.evaluate(
              ([cx, cy, sc]) => window.__demoDirector.zoomTo(cx, cy, sc),
              [x, y, Number(step.zoom) || 1.3]
            );
          }
          await page.locator(step.selector).first().click();
          await page.keyboard.type(step.text || '', { delay: step.delay ?? 45 });
          await sleep(step.ms ?? 500);
          break;
        }
        case 'scroll': {
          await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'smooth' }), step.y ?? 320);
          await sleep(step.ms ?? 650);
          break;
        }
        case 'zoom': {
          await ensureOverlay();
          const { x, y } = await getTargetCenter(page, step.selector);
          await page.evaluate(
            ([cx, cy, sc]) => window.__demoDirector.zoomTo(cx, cy, sc),
            [x, y, Number(step.scale) || 1.35]
          );
          await sleep(step.ms ?? 800);
          break;
        }
        case 'resetZoom': {
          await ensureOverlay();
          await page.evaluate(() => window.__demoDirector.zoomTo(0, 0, 1));
          await sleep(step.ms ?? 650);
          break;
        }
        case 'spotlight': {
          await ensureOverlay();
          const { box } = await getTargetCenter(page, step.selector);
          await page.evaluate((r) => window.__demoDirector.spotlightRect(r), box);
          await sleep(step.ms ?? 900);
          break;
        }
        case 'clearSpotlight': {
          await ensureOverlay();
          await page.evaluate(() => window.__demoDirector.spotlightRect(null));
          await sleep(step.ms ?? 350);
          break;
        }
      }
    }
    finished = true;
  } finally {
    await context.close();
    await browser.close();
    // A failed step leaves a half-recorded page@<hash>.webm behind; remove it.
    if (!finished) {
      try {
        fs.unlinkSync(await video.path());
      } catch {
        // ignore
      }
    }
  }

  const rawWebm = await video.path();
  const targetWebm = path.join(outDir, `${baseName}.webm`);
  fs.renameSync(rawWebm, targetWebm);

  return exportMedia(targetWebm, outDir, baseName, {
    gifWidth: presetKey === 'vertical' ? 540 : 960,
    fps: script.fps || 15,
  });
}
