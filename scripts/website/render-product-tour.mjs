import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const storyboardArg = process.argv[2];
if (!storyboardArg) {
  console.error('Usage: node scripts/website/render-product-tour.mjs <storyboard.json>');
  process.exit(1);
}

const storyboardPath = resolve(storyboardArg);
const storyboard = JSON.parse(readFileSync(storyboardPath, 'utf8'));
const { slug, duration, fps = 60, width: W = 2880, height: H = 1800 } = storyboard;
const framesDir = resolve('src/client/website/public/assets/tours', slug, 'frames');
const outputDir = resolve('src/client/website/public/assets/motion');
mkdirSync(outputDir, { recursive: true });

for (const [font, family] of [
  ['Inter.ttf', 'Inter'],
  ['DMMono-Regular.ttf', 'DM Mono'],
]) {
  if (!GlobalFonts.registerFromPath(resolve('src/client/website/public/assets/fonts', font), family)) {
    throw new Error(`Cannot load ${font}`);
  }
}

const css = readFileSync('src/client/website/globals.css', 'utf8');
const token = (name) => {
  const value = css.match(new RegExp(`--lk-${name}:\\s*([^;]+);`))?.[1];
  if (!value) throw new Error(`Missing token ${name}`);
  return value;
};
const C = {
  bg: token('bg'),
  panel: token('panel'),
  line: token('border'),
  text: token('text'),
  muted: token('muted'),
  blue: token('accent-soft'),
  accent: token('accent'),
};

const smooth = (x) => {
  const v = Math.max(0, Math.min(1, x));
  return v * v * (3 - 2 * v);
};

function beatAtTime(beats, time) {
  let current = beats[0];
  let next = beats[1] ?? beats[0];
  for (let index = 0; index < beats.length - 1; index++) {
    if (time >= beats[index].at && time < beats[index + 1].at) {
      current = beats[index];
      next = beats[index + 1];
      break;
    }
    if (time >= beats[beats.length - 1].at) {
      current = beats[beats.length - 1];
      next = beats[beats.length - 1];
    }
  }
  const span = Math.max(next.at - current.at, 0.001);
  const progress = current === next ? 1 : smooth((time - current.at) / span);
  return { current, next, progress };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function zoomRect(beat) {
  const z = beat.zoom ?? { x: 0, y: 0, w: 1, h: 1 };
  return z;
}

async function loadFrames(storyboardFrames) {
  const images = new Map();
  for (const [key, file] of Object.entries(storyboardFrames)) {
    const path = resolve(framesDir, file);
    if (!existsSync(path)) throw new Error(`Missing frame ${path}`);
    images.set(key, await loadImage(path));
  }
  return images;
}

function drawZoomedFrame(ctx, image, rect, canvasW, canvasH) {
  const sx = rect.x * image.width;
  const sy = rect.y * image.height;
  const sw = Math.max(rect.w * image.width, 1);
  const sh = Math.max(rect.h * image.height, 1);
  const padding = 48;
  const targetW = canvasW - padding * 2;
  const targetH = canvasH - padding * 2;
  const scale = Math.min(targetW / sw, targetH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (canvasW - dw) / 2;
  const dy = (canvasH - dh) / 2;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.strokeRect(dx, dy, dw, dh);
}

function drawClick(ctx, xy, age, canvasW, canvasH) {
  if (!xy || age > 0.45) return;
  const x = xy[0] * canvasW;
  const y = xy[1] * canvasH;
  const radius = 18 + age * 90;
  const alpha = 1 - age / 0.45;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(111, 75, 242, ${alpha})`;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(111, 75, 242, ${Math.min(1, alpha + 0.2)})`;
  ctx.fill();
}

function drawLabel(ctx, text, canvasW) {
  if (!text) return;
  ctx.font = '500 22px "DM Mono", monospace';
  ctx.fillStyle = C.blue;
  ctx.fillText(text.toUpperCase(), 64, H - 64);
}

async function command(args) {
  const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  const [code] = await once(p, 'exit');
  if (code !== 0) throw new Error(`ffmpeg exited ${code}`);
}

const images = await loadFrames(storyboard.frames);
const beats = storyboard.beats;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
const file = resolve(outputDir, slug);

console.log(`Rendering product tour ${slug} (${duration}s @ ${fps}fps)`);

const encoder = spawn(
  'ffmpeg',
  [
    '-y',
    '-v',
    'error',
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgba',
    '-video_size',
    `${W}x${H}`,
    '-framerate',
    String(fps),
    '-i',
    'pipe:0',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    `${file}.mp4`,
  ],
  { stdio: ['pipe', 'ignore', 'inherit'] },
);
const done = once(encoder, 'exit');

for (let frame = 0; frame < duration * fps; frame++) {
  const time = frame / fps;
  const { current, next, progress } = beatAtTime(beats, time);
  const from = zoomRect(current);
  const to = zoomRect(next);
  const rect = {
    x: lerp(from.x, to.x, progress),
    y: lerp(from.y, to.y, progress),
    w: lerp(from.w, to.w, progress),
    h: lerp(from.h, to.h, progress),
  };
  const frameKey = progress < 0.5 ? current.frame : next.frame;
  const image = images.get(frameKey) ?? images.get(current.frame);
  drawZoomedFrame(ctx, image, rect, W, H);
  const click = current.click ?? next.click;
  const clickAge = click ? (time - current.at) : 1;
  drawClick(ctx, click, clickAge, W, H);
  drawLabel(ctx, current.label ?? next.label, W);
  if (frame === Math.floor(duration * fps * 0.68)) {
    writeFileSync(`${file}.png`, canvas.encodeSync('png'));
    writeFileSync(`${file}.webp`, canvas.encodeSync('webp', 85));
  }
  if (!encoder.stdin.write(canvas.data())) await once(encoder.stdin, 'drain');
}

encoder.stdin.end();
const [code] = await done;
if (code !== 0) throw new Error(`H264 failed ${code}`);

await command([
  '-y',
  '-v',
  'error',
  '-i',
  `${file}.mp4`,
  '-an',
  '-c:v',
  'libvpx-vp9',
  '-b:v',
  '0',
  '-crf',
  '34',
  '-deadline',
  'realtime',
  '-cpu-used',
  '8',
  '-row-mt',
  '1',
  '-threads',
  '2',
  `${file}.webm`,
]);

const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const record = {
  slug,
  source: 'product tour',
  generator: 'scripts/website/render-product-tour.mjs',
  storyboard: storyboardArg,
  width: W,
  height: H,
  fps,
  duration,
  sha256: {
    mp4: sha(`${file}.mp4`),
    webm: sha(`${file}.webm`),
    png: sha(`${file}.png`),
    webp: sha(`${file}.webp`),
  },
};
writeFileSync(`${file}.json`, `${JSON.stringify(record, null, 2)}\n`);
console.log(`Finished ${slug}`);
