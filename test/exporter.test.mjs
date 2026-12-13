import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateScript, PRESETS, exportMedia, gifPlan, gifWidthFor, hasFfmpeg, GIF_LADDER } from '../src/exporter.mjs';

test('validateScript accepts valid demo scripts', () => {
  assert.equal(
    validateScript({
      name: 'ok',
      steps: [
        { action: 'goto', url: 'http://127.0.0.1:3000' },
        { action: 'caption', text: 'Hello' },
        { action: 'click', selector: '#btn', zoom: 1.3 },
        { action: 'resetZoom' },
      ],
    }),
    true
  );
});

test('validateScript rejects unknown actions', () => {
  assert.throws(
    () => validateScript({ steps: [{ action: 'explode' }] }),
    /Invalid action/
  );
});

test('PRESETS includes landscape and vertical formats', () => {
  assert.equal(PRESETS.landscape.width, 1280);
  assert.equal(PRESETS.vertical.height, 1280);
});

test('validateScript rejects steps missing their selector or url', () => {
  assert.throws(() => validateScript({ steps: [{ action: 'click' }] }), /needs a "selector"/);
  assert.throws(() => validateScript({ steps: [{ action: 'spotlight', ms: 900 }] }), /needs a "selector"/);
  assert.throws(() => validateScript({ steps: [{ action: 'goto' }] }), /needs a "url"/);
});

test('bundled example scripts are valid', async () => {
  const dir = new URL('../examples/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    assert.equal(validateScript(JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))), true, f);
  }
});

test('gifWidthFor caps at 960 (540 portrait) and never upscales', () => {
  assert.equal(gifWidthFor(1280, 720), 960);
  assert.equal(gifWidthFor(720, 1280), 540);
  assert.equal(gifWidthFor(960, 960), 960);
  assert.equal(gifWidthFor(641, 400), 640); // even, not above the frame
  assert.equal(gifWidthFor(400, 300), 400);
});

test('gifPlan respects the frame-rate cap and drops duplicate steps', () => {
  assert.deepEqual(gifPlan(960, 15)[0], { width: 960, fps: 15 });
  const capped = gifPlan(960, 12);
  assert.deepEqual(capped[0], { width: 960, fps: 12 });
  assert.equal(capped.length, GIF_LADDER.length - 1); // 15 fps and 12 fps at full width collapse into one step
  for (const s of gifPlan(540, 30)) assert.equal(s.width % 2, 0);
});

const ffmpegMissing = !hasFfmpeg() && 'ffmpeg is not installed';

function synthVideo(dir) {
  const src = path.join(dir, 'src.mkv');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', '-t', '1.5', '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', src]);
  return src;
}
const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height,codec_name,pix_fmt', '-of', 'json', file], { encoding: 'utf8' })).streams[0];

test('exportMedia writes an MP4 and a GIF within budget, and cleans up', { skip: ffmpegMissing }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-export-'));
  const src = synthVideo(dir);
  const res = await exportMedia(src, dir, 'clip', { gifWidth: gifWidthFor(640, 360), fps: 12 });
  assert.equal(res.warning, null);
  assert.deepEqual(res.gif, { width: 640, fps: 12 });
  const mp4 = probe(res.mp4Path);
  assert.equal(mp4.codec_name, 'h264');
  assert.equal(mp4.pix_fmt, 'yuv420p');
  assert.equal(mp4.width, 640);
  assert.equal(probe(res.gifPath).width, 640);
  assert.equal(res.gifBytes, fs.statSync(res.gifPath).size);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['clip.gif', 'clip.mp4', 'src.mkv']);
});

test('exportMedia steps down the ladder when the GIF is over budget', { skip: ffmpegMissing }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-export-'));
  const src = synthVideo(dir);
  const res = await exportMedia(src, dir, 'tiny', { gifWidth: 640, fps: 15, budget: 1000, mp4: false });
  assert.equal(res.mp4Path, null);
  assert.deepEqual(res.gif, gifPlan(640, 15).at(-1));
  assert.match(res.warning, /above the .* MB README budget; shorten the script/);
  assert.ok(fs.existsSync(res.gifPath));
});

test('exportMedia handles odd frame sizes', { skip: ffmpegMissing }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-export-'));
  const src = path.join(dir, 'odd.mkv');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=401x301:rate=30', '-t', '0.5', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv444p', src]);
  const res = await exportMedia(src, dir, 'odd', { gifWidth: gifWidthFor(401, 301), gif: false });
  assert.equal(probe(res.mp4Path).width, 400);
});
