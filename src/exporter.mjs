import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Kept here as well so existing `import { PRESETS, validateScript } from '.../exporter.mjs'` keeps working.
export { PRESETS, validateScript } from './script.mjs';

let ffmpegFound;
export function hasFfmpeg() {
  if (ffmpegFound === undefined) {
    try {
      execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
      ffmpegFound = true;
    } catch {
      ffmpegFound = false;
    }
  }
  return ffmpegFound;
}

/** Run ffmpeg; rejects with the last lines of its log on failure. */
export function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    proc.stderr.on('data', (d) => { log += d; });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg failed (exit ${code}): ${log.trim().split('\n').slice(-3).join(' | ')}`));
    });
  });
}

// GitHub stops rendering README images above ~10 MB; stay under this, stepping down size and frame rate.
export const GIF_BUDGET_BYTES = 8 * 1024 * 1024;
export const GIF_LADDER = [
  { scale: 1, fps: 15 },
  { scale: 1, fps: 12 },
  { scale: 0.8, fps: 10 },
  { scale: 0.65, fps: 10 },
  { scale: 0.5, fps: 8 },
];

/** GIF width for a frame of the given width: at most 960 px (540 for portrait), never upscaled, always even. */
export function gifWidthFor(width, height) {
  const cap = height > width ? 540 : 960;
  return Math.floor(Math.min(cap, width) / 2) * 2;
}

/** The ladder steps to try under a frame-rate cap, without duplicates. */
export function gifPlan(gifWidth, fps) {
  const seen = new Set();
  const plan = [];
  for (const step of GIF_LADDER) {
    const width = Math.round((gifWidth * step.scale) / 2) * 2;
    const f = Math.min(step.fps, fps);
    const key = `${width}@${f}`;
    if (!seen.has(key)) {
      seen.add(key);
      plan.push({ width, fps: f });
    }
  }
  return plan;
}

/**
 * Two-pass palette GIF. Identical consecutive frames are merged into one longer frame (mpdecimate),
 * and only the changed rectangle of each frame is stored, so pauses in the demo cost almost nothing.
 */
export async function encodeGif(src, gifPath, { width, fps, palettePath }) {
  const base = `fps=${fps},scale=${width}:-2:flags=lanczos,mpdecimate=hi=64*4:lo=64:frac=0.1:max=${fps * 4}`;
  await ffmpeg(['-i', src, '-vf', `${base},palettegen=stats_mode=diff:max_colors=256`, '-frames:v', '1', '-update', '1', palettePath]);
  await ffmpeg([
    '-i', src, '-i', palettePath,
    '-lavfi', `${base}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
    '-fps_mode', 'vfr', '-loop', '0', gifPath,
  ]);
  return fs.statSync(gifPath).size;
}

/** H.264 MP4 that plays everywhere (X, Douyin, Xiaohongshu, WeChat): yuv420p, even size, fast start. */
export async function encodeMp4(src, mp4Path, { fps = 30 } = {}) {
  await ffmpeg([
    '-i', src, '-r', String(fps),
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', // H.264 4:2:0 needs even dimensions
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'animation', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', mp4Path,
  ]);
}

/**
 * Turn a recording into the deliverables: an MP4 and a README GIF that fits `budget` bytes.
 * `src` can be any video ffmpeg reads (the lossless master, or a Playwright .webm).
 * MP4 and GIF are encoded in parallel.
 */
export async function exportMedia(src, outDir, baseName, {
  gifWidth = 960,
  fps = 12,
  budget = GIF_BUDGET_BYTES,
  mp4 = true,
  gif = true,
} = {}) {
  const mp4Path = path.join(outDir, `${baseName}.mp4`);
  const gifPath = path.join(outDir, `${baseName}.gif`);
  const result = { webmPath: src.endsWith('.webm') ? src : null, mp4Path: null, gifPath: null, gifBytes: 0, gif: null, warning: null };

  if (!hasFfmpeg()) {
    result.warning = 'ffmpeg not found on PATH. Install ffmpeg (e.g. `brew install ffmpeg`) to export MP4 & optimized README GIF.';
    return result;
  }

  const jobs = [];
  if (mp4) jobs.push(encodeMp4(src, mp4Path).then(() => { result.mp4Path = mp4Path; }));
  if (gif) {
    jobs.push((async () => {
      const palettePath = path.join(outDir, `.${baseName}-palette.png`);
      const tmpGif = path.join(outDir, `.${baseName}.tmp.gif`);
      try {
        let size = 0;
        for (const step of gifPlan(gifWidth, fps)) {
          size = await encodeGif(src, tmpGif, { ...step, palettePath });
          result.gif = step;
          if (size <= budget) break;
        }
        fs.renameSync(tmpGif, gifPath);
        result.gifPath = gifPath;
        result.gifBytes = size;
        if (size > budget) {
          result.warning = `GIF is ${(size / 1048576).toFixed(1)} MB, above the ${(budget / 1048576).toFixed(1)} MB README budget; shorten the script.`;
        }
      } finally {
        fs.rmSync(palettePath, { force: true });
        fs.rmSync(tmpGif, { force: true });
      }
    })());
  }
  await Promise.all(jobs);
  return result;
}
