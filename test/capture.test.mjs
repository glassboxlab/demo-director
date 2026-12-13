import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameClock } from '../src/capture.mjs';
import { originFor, STUDIO_OVERLAY_SCRIPT } from '../src/overlay.mjs';

test('FrameClock resamples irregular frames to a constant rate', () => {
  const clock = new FrameClock(30);
  assert.equal(clock.push(100.0), 0); // first frame: nothing to flush yet
  assert.equal(clock.push(100.1), 3); // 0.1 s of the first frame = 3 frames at 30 fps
  assert.equal(clock.push(100.11), 0); // too soon for another output frame
  assert.equal(clock.push(101.1), 30); // a 1 s pause is held, not dropped
  assert.equal(clock.end(101.2), 3);
  assert.equal(clock.emitted, 36); // 1.2 s * 30 fps
});

test('FrameClock always emits the last frame once', () => {
  const clock = new FrameClock(30);
  clock.push(5);
  assert.equal(clock.end(5), 1);
  assert.equal(clock.emitted, 1);
  assert.equal(new FrameClock(30).end(5), 0); // no frames at all
});

test('originFor centers the target when it can and never leaves the frame', () => {
  const W = 1280;
  assert.equal(originFor(640, W, 1.5), 640); // centered target stays put
  for (const scale of [1.1, 1.32, 2, 4]) {
    for (let p = 0; p <= W; p += 32) {
      const o = originFor(p, W, scale);
      assert.ok(o >= 0 && o <= W, `origin inside the frame (p=${p}, s=${scale})`);
      const landed = o + scale * (p - o);
      assert.ok(landed >= -1e-9 && landed <= W + 1e-9, `target on screen (p=${p}, s=${scale}, at ${landed})`);
      assert.ok(Math.abs(landed - W / 2) <= Math.abs(p - W / 2) + 1e-9, 'target moves toward the center, not away');
      // the zoomed page still covers the frame: left edge maps <= 0, right edge >= W
      assert.ok(o * (1 - scale) <= 1e-9 && o + scale * (W - o) >= W - 1e-9);
    }
  }
});

test('the overlay script is valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(STUDIO_OVERLAY_SCRIPT));
});
