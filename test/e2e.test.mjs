// End-to-end: drive the CLI against the bundled sample app in examples/quickstart.
// Skips itself when Chromium (npx playwright install chromium) or ffmpeg is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasFfmpeg } from '../src/exporter.mjs';
import { STUDIO_OVERLAY_SCRIPT, ZOOM_MS } from '../src/overlay.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const bin = path.join(root, 'bin', 'demo-director.mjs');
const app = path.join(root, 'examples', 'quickstart', 'index.html');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-e2e-'));

const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, encoding: 'utf8', timeout: 120000 });
const writeScript = (name, script) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, JSON.stringify(script, null, 2));
  return p;
};

let chromium = null;
try {
  ({ chromium } = await import('playwright'));
  const b = await chromium.launch();
  await b.close();
} catch {
  chromium = null;
}
const noBrowser = !chromium && 'Chromium is not installed (npx playwright install chromium)';
const noRecording = noBrowser || (!hasFfmpeg() && 'ffmpeg is not installed');

test('CLI: help, version, schema and bad arguments', () => {
  const help = cli('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /demo-director init/);
  assert.match(help.stdout, /landscape +1280x720/);
  assert.match(cli('--version').stdout.trim(), /^\d+\.\d+\.\d+/);
  assert.equal(JSON.parse(cli('schema').stdout).title, 'demo-director script');

  const badPreset = cli('record', path.join(root, 'examples', 'quickstart.demo.json'), '--preset', 'wide');
  assert.equal(badPreset.status, 1);
  assert.match(badPreset.stderr, /Unknown preset "wide"/);
  assert.match(cli('record', 'missing.json').stderr, /Demo script not found: missing\.json/);
  assert.match(cli('record', 'x.json', '--speed', '2').stderr, /Unknown option --speed/);
  assert.match(cli('frobnicate').stderr, /Unknown command/);
});

test('CLI: init writes a valid starter and refuses to overwrite', () => {
  const made = cli('init', 'starter.json', '--url', 'http://localhost:5173');
  assert.equal(made.status, 0, made.stderr);
  const script = JSON.parse(fs.readFileSync(path.join(tmp, 'starter.json'), 'utf8'));
  assert.equal(script.steps[0].url, 'http://localhost:5173');
  assert.equal(cli('check', 'starter.json').status, 0);
  const again = cli('init', 'starter.json');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);
});

test('CLI: check reports script problems with file:line', () => {
  fs.writeFileSync(path.join(tmp, 'broken.json'), '{\n  "steps": [\n    { "action": "goto", "url": "http://x" },\n    { "action": "clik", "selector": "#a" }\n  ]\n}\n');
  const res = cli('check', 'broken.json');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /broken\.json:4:\d+ {2}Invalid action at steps\[1\]: "clik"\. Did you mean "click"\?/);
});

test('check --live runs the quickstart steps without recording', { skip: noBrowser }, () => {
  const res = cli('check', path.join(root, 'examples', 'quickstart.demo.json'), '--live', '--quiet');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /OK: all 15 steps ran/);
  assert.deepEqual(fs.readdirSync(tmp).filter((f) => /\.(mp4|gif|webm)$/.test(f)), []);
});

test('a missing selector fails with the step, the line, a hint and a screenshot', { skip: noBrowser }, () => {
  const script = writeScript('typo.json', {
    name: 'typo',
    steps: [
      { action: 'goto', url: app },
      { action: 'click', selector: '#deploi', timeout: 800 },
    ],
  });
  const res = cli('record', script, '--out', 'typo-out');
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Step 2\/2 \(click #deploi\) at \S*typo\.json:\d+ failed: no element matches "#deploi" \(waited 800 ms\); the page has #deploy/);
  assert.ok(fs.existsSync(path.join(tmp, 'typo-out', 'typo.failure.png')));
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'typo-out')), ['typo.failure.png']);
});

test('optional steps are skipped with a warning; retries are logged', { skip: noBrowser }, () => {
  const script = writeScript('optional.json', {
    steps: [
      { action: 'goto', url: app },
      { action: 'click', selector: '.cookie-banner button', optional: true, retries: 1, timeout: 300 },
      { action: 'waitFor', text: 'Shipboard' },
    ],
  });
  const res = cli('check', script, '--live');
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /retry 1\/1: no element matches/);
  assert.match(res.stdout, /Step 2\/3 .* skipped \(optional\)/);
});

test('records the quickstart app to a sharp MP4 and a GIF within budget', { skip: noRecording, timeout: 120000 }, () => {
  const script = writeScript('short.json', {
    name: 'short',
    colorScheme: 'dark',
    steps: [
      { action: 'goto', url: app, delay: 300 },
      { action: 'caption', text: 'Hello from the e2e test', ms: 400 },
      { action: 'type', selector: '#new-task', text: 'Ship it', delay: 10, zoom: true, ms: 100 },
      { action: 'press', key: 'Enter' },
      { action: 'waitFor', text: 'Ship it' },
      { action: 'resetZoom', ms: 300 },
      { action: 'click', selector: '#deploy', zoom: 1.4, ms: 300 },
    ],
  });
  const res = cli('record', script, '--out', 'rec', '--gif-max-mb', '3');
  assert.equal(res.status, 0, res.stderr + res.stdout);
  const out = path.join(tmp, 'rec');
  assert.deepEqual(fs.readdirSync(out).sort(), ['short.gif', 'short.mp4']); // no temp files left behind

  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,avg_frame_rate,pix_fmt:format=duration', '-of', 'json', path.join(out, 'short.mp4')], { encoding: 'utf8' }));
  const v = info.streams[0];
  assert.equal(`${v.width}x${v.height}`, '1280x720');
  assert.equal(v.avg_frame_rate, '30/1');
  assert.equal(v.pix_fmt, 'yuv420p');
  const seconds = Number(info.format.duration);
  // holds: 400 + 100 + 400 + 0 + 300 + 300, plus cursor glides, typing and zooms
  assert.ok(seconds > 2.5 && seconds < 9, `duration ${seconds}s`);

  const gifBytes = fs.statSync(path.join(out, 'short.gif')).size;
  assert.ok(gifBytes < 3 * 1024 * 1024, `GIF ${gifBytes} bytes`);

  // The first frame is the loaded page, not a blank white one.
  const frame = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(out, 'short.mp4'), '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  assert.ok(frame[0] < 80 && frame[1] < 80 && frame[2] < 80, `first frame average color ${[...frame]}`);
});

test('zooming keeps the target under the cursor and on screen', { skip: noBrowser }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(pathToFileURL(app).href);
    await page.evaluate(STUDIO_OVERLAY_SCRIPT);
    for (const [selector, scale] of [['#deploy', 1.4], ['#new-task', 1.3], ['#kpis .kpi', 2]]) {
      const box = await page.locator(selector).first().boundingBox();
      const aim = await page.evaluate(([x, y, s]) => window.__demoDirector.zoomTo(x, y, s), [box.x + box.width / 2, box.y + box.height / 2, scale]);
      await page.waitForTimeout(ZOOM_MS + 150);
      const after = await page.locator(selector).first().boundingBox();
      const cx = after.x + after.width / 2, cy = after.y + after.height / 2;
      assert.ok(Math.abs(cx - aim.x) < 2 && Math.abs(cy - aim.y) < 2, `${selector}: aim ${JSON.stringify(aim)} vs actual ${cx},${cy}`);
      assert.ok(cx > 0 && cx < 1280 && cy > 0 && cy < 720, `${selector} on screen after zoom`);
      const cursor = await page.evaluate(() => window.__demoDirector.position());
      assert.ok(Math.abs(cursor.x - aim.x) < 2 && Math.abs(cursor.y - aim.y) < 2, `${selector}: cursor follows the zoom`);
      await page.evaluate(() => window.__demoDirector.zoomTo(0, 0, 1));
      await page.waitForTimeout(ZOOM_MS + 150);
    }
    // zoom-out drops the transform so the page's own fixed elements work again
    assert.equal(await page.evaluate(() => document.body.style.transform), '');
  } finally {
    await browser.close();
  }
});

test('the overlay survives navigation and keeps the caption', { skip: noBrowser }, () => {
  const second = path.join(tmp, 'second.html');
  fs.writeFileSync(second, '<!doctype html><title>2</title><body style="background:#123"><h1 id="two">Second page</h1></body>');
  const script = writeScript('nav.json', {
    steps: [
      { action: 'goto', url: app },
      { action: 'caption', text: 'Stays across pages' },
      { action: 'goto', url: second },
      { action: 'move', selector: '#two' },
      { action: 'waitFor', selector: '#dd-caption.visible', state: 'attached' },
      { action: 'waitFor', selector: '#dd-cursor', state: 'attached' },
    ],
  });
  const res = cli('check', script, '--live');
  assert.equal(res.status, 0, res.stderr + res.stdout);
});
