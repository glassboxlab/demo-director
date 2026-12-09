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

export function exportMedia(webmPath, outDir, baseName, { gifWidth = 960, fps = 15 } = {}) {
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

  // 2. Two-pass palette-optimized README GIF (crisp colors, compact file size)
  const filter = `fps=${fps},scale=${gifWidth}:-1:flags=lanczos`;
  execFileSync('ffmpeg', ['-y', '-i', webmPath, '-vf', `${filter},palettegen=stats_mode=diff`, palettePath], {
    stdio: 'ignore',
  });
  execFileSync(
    'ffmpeg',
    ['-y', '-i', webmPath, '-i', palettePath, '-lavfi', `${filter} [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=3`, gifPath],
    { stdio: 'ignore' }
  );

  try {
    fs.unlinkSync(palettePath);
  } catch {
    // ignore
  }

  return { webmPath, mp4Path, gifPath, warning: null };
}
