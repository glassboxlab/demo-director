/**
 * Lossless frame capture over the Chrome DevTools screencast.
 *
 * Chrome sends a PNG whenever the page repaints (up to 60 per second), stamped with the time it was drawn.
 * We resample that stream to a constant frame rate on the fly and pipe it to ffmpeg, which writes a
 * lossless master. Compared with Playwright's built-in recorder (VP8 at about 1 Mbit/s, 25 fps) the
 * master is pixel-exact, so text stays sharp and static areas are identical from frame to frame,
 * which is what keeps the GIF small.
 */
import { spawn } from 'node:child_process';

/**
 * Given the time of each incoming frame, decide how many copies of the previous frame to emit
 * so the output runs at a constant `fps`. Pure, so it can be unit tested.
 */
export class FrameClock {
  constructor(fps) {
    this.fps = fps;
    this.t0 = null;
    this.emitted = 0;
  }

  /** A new frame drawn at time t (seconds). Returns how many copies of the previous frame to write first. */
  push(t) {
    if (this.t0 === null) {
      this.t0 = t;
      return 0;
    }
    return this.#advanceTo(t);
  }

  /** Recording ends at time t. Returns how many copies of the last frame to write (at least one). */
  end(t) {
    if (this.t0 === null) return 0;
    const n = this.#advanceTo(t);
    if (n > 0) return n;
    this.emitted++;
    return 1;
  }

  #advanceTo(t) {
    const due = Math.floor((t - this.t0) * this.fps + 1e-6);
    const n = Math.max(0, due - this.emitted);
    this.emitted += n;
    return n;
  }
}

export class ScreencastCapture {
  /**
   * @param {import('playwright').Page} page
   * @param {{ outFile: string, fps?: number, ffmpeg?: string }} opts
   */
  constructor(page, { outFile, fps = 30, ffmpeg = 'ffmpeg' }) {
    this.page = page;
    this.outFile = outFile;
    this.fps = fps;
    this.ffmpegBin = ffmpeg;
    this.clock = new FrameClock(fps);
    this.last = null;
    this.offset = null; // wall clock minus browser frame clock
    this.frames = 0;
    this.stderr = '';
  }

  async start() {
    // Lossless H.264 in 4:4:4: exact pixels, small for screen content because repeated frames cost almost nothing.
    this.proc = spawn(this.ffmpegBin, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(this.fps), '-i', '-',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-pix_fmt', 'yuv444p',
      this.outFile,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });
    this.proc.stderr.on('data', (d) => { this.stderr += d; });
    this.proc.stdin.on('error', () => { /* reported through the exit code */ });
    this.exited = new Promise((resolve) => this.proc.on('close', resolve));
    this.spawnError = new Promise((resolve) => this.proc.on('error', resolve));

    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on('Page.screencastFrame', (f) => this.#onFrame(f));
    await this.cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  }

  #onFrame({ data, metadata, sessionId }) {
    this.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    if (this.stopped) return;
    const t = metadata.timestamp ?? Date.now() / 1000;
    const lag = Date.now() / 1000 - t;
    if (this.offset === null || lag < this.offset) this.offset = lag;
    const repeats = this.clock.push(t);
    for (let k = 0; k < repeats; k++) this.#write(this.last);
    this.last = Buffer.from(data, 'base64');
    this.frames++;
  }

  #write(buf) {
    if (buf && this.proc.stdin.writable) this.proc.stdin.write(buf);
  }

  /** Stop capturing and wait for the master file. Returns its duration in seconds. */
  async stop() {
    if (this.stopped) return 0;
    this.stopped = true;
    const endT = Date.now() / 1000 - (this.offset ?? 0);
    try {
      await this.cdp.send('Page.stopScreencast');
    } catch {
      // the page may already be gone
    }
    const repeats = this.clock.end(endT);
    for (let k = 0; k < repeats; k++) this.#write(this.last);
    this.proc.stdin.end();
    const code = await Promise.race([this.exited, this.spawnError.then((e) => { throw e; })]);
    if (code !== 0) throw new Error(`ffmpeg could not write the recording (exit ${code}): ${this.stderr.trim().split('\n').pop()}`);
    if (!this.clock.emitted) throw new Error('No frames were captured.');
    return this.clock.emitted / this.fps;
  }

  /** Abort without producing a file. */
  kill() {
    this.stopped = true;
    try { this.proc?.kill('SIGKILL'); } catch { /* already gone */ }
  }
}
