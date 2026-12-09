import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const PRESETS = {
  landscape: { width: 1280, height: 720, label: '16:9 Landscape (README / X / HN)' },
  vertical: { width: 720, height: 1280, label: '9:16 Vertical (Douyin / Xiaohongshu / Reels)' },
  square: { width: 960, height: 960, label: '1:1 Square' },
};

export function validateScript(script) {
  if (!script || typeof script !== 'object') {
    throw new Error('Demo script must be a JSON object.');
  }
  if (!Array.isArray(script.steps) || script.steps.length === 0) {
    throw new Error('Demo script must contain a non-empty "steps" array.');
  }
  const allowed = new Set([
    'goto',
    'wait',
    'caption',
    'move',
    'click',
    'type',
    'scroll',
    'zoom',
    'resetZoom',
    'spotlight',
    'clearSpotlight',
  ]);
  for (let i = 0; i < script.steps.length; i++) {
    const step = script.steps[i];
    if (!step || !allowed.has(step.action)) {
      throw new Error(`Invalid action at steps[${i}]: "${step?.action}". Allowed: ${[...allowed].join(', ')}`);
    }
    if (['move', 'click', 'type', 'zoom', 'spotlight'].includes(step.action) && typeof step.selector !== 'string') {
      throw new Error(`steps[${i}] (${step.action}) needs a "selector".`);
    }
    if (step.action === 'goto' && typeof step.url !== 'string') {
      throw new Error(`steps[${i}] (goto) needs a "url".`);
    }
  }
  return true;
}

export function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// GitHub stops rendering README images above ~10 MB; stay under this, stepping down size and frame rate.
export const GIF_BUDGET_BYTES = 8 * 1024 * 1024;
export const GIF_LADDER = [
  { scale: 1, fps: 12 },
  { scale: 0.8, fps: 10 },
  { scale: 0.65, fps: 10 },
  { scale: 0.5, fps: 8 },
];

/** Two-pass palette GIF; only the changed rectangle of each frame is stored. */
function encodeGif(src, gifPath, palettePath, width, fps) {
  const filter = `fps=${fps},scale=${width}:-2:flags=lanczos`;
  execFileSync('ffmpeg', ['-y', '-i', src, '-vf', `${filter},palettegen=stats_mode=diff:max_colors=192`, palettePath], { stdio: 'ignore' });
  execFileSync(
    'ffmpeg',
    ['-y', '-i', src, '-i', palettePath, '-lavfi', `${filter} [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`, gifPath],
    { stdio: 'ignore' }
  );
  return fs.statSync(gifPath).size;
}

export function exportMedia(webmPath, outDir, baseName, { gifWidth = 960, fps = 12, budget = GIF_BUDGET_BYTES } = {}) {
  const mp4Path = path.join(outDir, `${baseName}.mp4`);
  const gifPath = path.join(outDir, `${baseName}.gif`);
  const palettePath = path.join(outDir, `.${baseName}-palette.png`);

  if (!hasFfmpeg()) {
    return {
      webmPath,
      mp4Path: null,
      gifPath: null,
      warning: 'ffmpeg not found on PATH. Install ffmpeg (e.g. `brew install ffmpeg`) to export MP4 & optimized README GIF.',
    };
  }

  // 1. High-compatibility MP4 (H.264 yuv420p for X, Douyin, Xiaohongshu, WeChat)
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      webmPath,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '20',
      '-preset',
      'medium',
      '-movflags',
      '+faststart',
      mp4Path,
    ],
    { stdio: 'ignore' }
  );

  // 2. Palette-optimized README GIF, stepped down until it fits the size budget
  let size = 0, used = null;
  for (const step of GIF_LADDER) {
    const width = Math.round((gifWidth * step.scale) / 2) * 2;
    const f = Math.min(step.fps, fps);
    size = encodeGif(mp4Path, gifPath, palettePath, width, f);
    used = { width, fps: f };
    if (size <= budget) break;
  }

  try {
    fs.unlinkSync(palettePath);
  } catch {
    // ignore
  }

  const warning = size > budget ? `GIF is ${(size / 1048576).toFixed(1)} MB, above the ${(budget / 1048576).toFixed(0)} MB README budget; shorten the script.` : null;
  return { webmPath, mp4Path, gifPath, gifBytes: size, gif: used, warning };
}
