import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Records the real renderer through CDP `Page.startScreencast`.
 *
 * Frames arrive only when something on screen changes, each with a wall-clock timestamp.
 * We keep every frame and its timestamp, then hand ffmpeg a concat list with exact per-frame
 * durations, so idle moments stay idle and motion keeps its real pacing. Nothing is zoomed or
 * synthesised after the fact.
 */
export class ScreencastRecorder {
  constructor(page, { framesDir, scale = 2, quality = 90 }) {
    this.page = page;
    this.framesDir = framesDir;
    this.scale = scale;
    this.quality = quality;
    this.frames = [];
    this.session = null;
  }

  async start() {
    rmSync(this.framesDir, { recursive: true, force: true });
    mkdirSync(this.framesDir, { recursive: true });
    const viewport = this.page.viewportSize();
    this.session = await this.page.context().newCDPSession(this.page);
    this.session.on('Page.screencastFrame', (event) => {
      const index = this.frames.length;
      const file = join(this.framesDir, `${String(index).padStart(5, '0')}.jpg`);
      writeFileSync(file, Buffer.from(event.data, 'base64'));
      this.frames.push({ file, time: event.metadata.timestamp });
      this.session.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
    });
    await this.session.send('Page.startScreencast', {
      format: 'jpeg',
      quality: this.quality,
      maxWidth: viewport.width * this.scale,
      maxHeight: viewport.height * this.scale,
      everyNthFrame: 1,
    });
    this.startedAt = Date.now() / 1000;
  }

  async stop() {
    this.endedAt = Date.now() / 1000;
    if (!this.session) return this.frames;
    await this.session.send('Page.stopScreencast').catch(() => undefined);
    await this.session.detach().catch(() => undefined);
    return this.frames;
  }

  /** Wall-clock length of the recording, from the first captured frame to stop(). */
  get durationSeconds() {
    return this.frames.length ? this.endedAt - this.frames[0].time : 0;
  }

  /**
   * Writes the ffmpeg concat list; the last frame holds until the recording ended. The concat
   * demuxer only honours the last `duration` when the file is repeated, and the repeat then inherits
   * that same hold, so encodeTour trims the output to `durationSeconds`.
   */
  writeConcatList(path) {
    const lines = [];
    for (let index = 0; index < this.frames.length; index += 1) {
      const frame = this.frames[index];
      const next = this.frames[index + 1];
      const duration = Math.max(0.001, (next ? next.time : this.endedAt) - frame.time);
      lines.push(`file '${frame.file}'`, `duration ${duration.toFixed(4)}`);
    }
    if (this.frames.length) lines.push(`file '${this.frames.at(-1).file}'`);
    writeFileSync(path, `${lines.join('\n')}\n`);
    return path;
  }
}

function ffmpeg(args) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`ffmpeg failed: ffmpeg ${args.join(' ')}`);
}

/**
 * Encodes the captured frames to mp4 (h264) and webm (vp9) plus a poster.
 * `fps` resamples the irregular screencast timeline to a constant frame rate; `duration` trims the
 * repeated final hold; `width` scales the output (frames are captured at 2x, so 2880 keeps them
 * retina-sharp).
 */
export function encodeTour({ concatList, outputBase, duration, width = 2880, fps = 30, posterAt = 0.5 }) {
  const filter = `fps=${fps},scale=${width}:-2:flags=lanczos,format=yuv420p`;
  const input = ['-f', 'concat', '-safe', '0', '-i', concatList, '-vf', filter, '-an', '-t', duration.toFixed(3)];
  ffmpeg([...input, '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', `${outputBase}.mp4`]);
  ffmpeg([...input, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', `${outputBase}.webm`]);
  ffmpeg(['-ss', String(posterAt), '-i', `${outputBase}.mp4`, '-frames:v', '1', '-q:v', '3', `${outputBase}.jpg`]);
  return { mp4: `${outputBase}.mp4`, webm: `${outputBase}.webm`, poster: `${outputBase}.jpg` };
}
