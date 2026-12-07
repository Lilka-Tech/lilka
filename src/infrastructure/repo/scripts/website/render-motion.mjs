import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const root = resolve('src/client/website/public/assets');
const output = resolve(root, 'motion');
mkdirSync(output, { recursive: true });
for (const [font, family] of [
  ['Inter.ttf', 'Inter'],
  ['DMMono-Regular.ttf', 'DM Mono'],
]) {
  if (!GlobalFonts.registerFromPath(resolve(root, 'fonts', font), family)) throw new Error(`Cannot load ${font}`);
}
const css = readFileSync('src/client/website/globals.css', 'utf8');
const token = (name) =>
  css.match(new RegExp(`--lk-${name}:\\s*([^;]+);`))?.[1] ||
  (() => {
    throw new Error(`Missing token ${name}`);
  })();
const C = {
  bg: token('bg'),
  panel: token('panel'),
  raised: token('raised'),
  line: token('border'),
  text: token('text'),
  muted: token('muted'),
  blue: token('accent-soft'),
  accent: token('accent'),
  red: '#ff5f57',
  green: '#3ecf8e',
};
const W = 2880,
  H = 1800,
  fps = 60;
const canvas = createCanvas(W, H),
  ctx = canvas.getContext('2d');
const smooth = (x) => {
  const v = Math.max(0, Math.min(1, x));
  return v * v * (3 - 2 * v);
};
function rect(x, y, w, h, fill = C.panel, stroke = null, r = 16) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
function text(value, x, y, size = 24, color = C.text, weight = 400, mono = false) {
  ctx.font = `${weight} ${size}px "${mono ? 'DM Mono' : 'Inter'}", "Inter"`;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}
function line(x, y, x2, y2, color = C.line, width = 2) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function label(value, x, y, color = C.blue) {
  text(value, x, y, 17, color, 500, true);
}
function base(title, subtitle, index) {
  ctx.resetTransform();
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.scale(2, 2);
  for (let x = 48; x < 1440; x += 32)
    for (let y = 48; y < 900; y += 32) {
      ctx.fillStyle = '#242428';
      ctx.fillRect(x, y, 1, 1);
    }
  label(`LILKA  /  ${index}`, 64, 66);
  text(title, 64, 144, 52, C.text, 600);
  text(subtitle, 66, 190, 22, C.muted);
  line(64, 820, 1376, 820);
  label('PROCESS, MADE VISIBLE', 64, 860, C.muted);
  text('Motion illustration · not a live app recording', 986, 860, 16, C.muted);
}
const steps = ['Collector', 'Planner', 'Executor', 'Reviewer'];
const details = [
  ['Read the relevant files', 'api.ts → context.md', 'Inputs become explicit.'],
  ['Define the implementation', 'context.md → plan.md', 'One focused contract per step.'],
  ['Implement and validate', 'plan.md → api.ts + tests', 'Tools follow the agent’s permissions.'],
  ['Review independently', 'diff → review.md', 'A fresh subagent for each review pass.'],
];
function flow(t, duration, rerun = false) {
  base(
    rerun ? 'Move forward. Go back. Refine.' : 'Four agents. One deliberate process.',
    rerun ? 'Context passes with the work. Every step stays inspectable.' : 'Collect → plan → execute → review',
    rerun ? '03' : '01',
  );
  const phase = t / duration;
  const sequence = rerun ? [0, 1, 2, 3, 2, 3, 0] : [0, 1, 2, 3, 0];
  const pos = phase * (sequence.length - 1),
    active = sequence[Math.floor(pos)],
    progress = pos % 1;
  steps.forEach((name, i) => {
    const x = 64 + i * 334;
    if (i < 3) {
      line(x + 288, 342, x + 334, 342, C.line, 2);
      if (active === i) {
        const p = smooth(progress);
        line(x + 288, 342, x + 288 + 46 * p, 342, C.blue, 3);
      }
    }
    rect(x, 272, 288, 158, C.panel, active === i ? C.blue : C.line);
    label(`0${i + 1}`, x + 24, 310, active === i ? C.blue : C.muted);
    text(name, x + 24, 364, 30, C.text, 500);
    text(active === i ? 'ACTIVE STEP' : 'FOCUSED AGENT', x + 24, 404, 13, active === i ? C.blue : C.muted, 400, true);
  });
  rect(64, 478, 1312, 276, C.panel, C.line);
  label(rerun && Math.floor(pos) === 4 ? 'REVISIT EXECUTOR' : 'CONTEXT HANDOFF', 96, 526);
  text(details[active][0], 96, 586, 38, C.text, 500);
  text(details[active][1], 96, 638, 24, C.blue, 400, true);
  text(details[active][2], 96, 710, 24, C.muted);
  const p = (Math.sin(phase * Math.PI * 2 - Math.PI / 2) + 1) / 2;
  rect(1050, 535, 260, 4, C.raised, null, 2);
  rect(1050, 535, Math.max(1, p * 260), 4, C.accent, null, 2);
}
function visibility(t, duration) {
  base('Open the context. Understand the call.', 'A readable contract behind every model request.', '04');
  const labels = ['System prompt', 'Tools', 'MCPs', 'Skills'];
  const active = Math.floor((t / duration) * 4) % 4;
  labels.forEach((v, i) => {
    rect(64, 254 + i * 122, 310, 96, active === i ? C.raised : C.panel, active === i ? C.blue : C.line);
    text(v, 92, 312 + i * 122, 26, active === i ? C.text : C.muted, 500);
  });
  rect(410, 254, 966, 462, C.panel, C.line);
  label('ILLUSTRATIVE REQUEST CONTEXT', 446, 302);
  const contents = [
    [
      'ROLE  /  REVIEWER',
      'Review only the supplied diff.',
      'Check the acceptance criteria.',
      'Delegate an independent review pass.',
      'Report evidence and open questions.',
    ],
    ['TOOLS  /  EXPLICIT ALLOWLIST', 'file_read', 'file_diff', 'spawn_subagent', 'No undeclared capabilities.'],
    ['MCP  /  PROJECT BINDING', 'Connection: project documentation', 'Access: read only', 'Origin: project configuration', 'Every call appears in the trace.'],
    [
      'SKILLS  /  LOADED CONTEXT',
      'review-checklist.md',
      'Origin: project harness',
      'Revision: pinned with this request',
      'Open the source. Inspect the instructions.',
    ],
  ];
  contents[active].forEach((v, i) => {
    text(v, 446, 364 + i * 62, i === 0 ? 20 : 25, i === 0 ? C.blue : C.text, 400, i === 0);
  });
  text('System · tools · connections · skills', 410, 776, 24, C.muted);
}
function permissions(t, duration) {
  base('One tool. A clear boundary.', 'Commit Agent · an illustrative permission decision', '05');
  const p = t / duration;
  const deny = p < 0.47 || p > 0.96;
  const color = deny ? C.red : C.green;
  rect(64, 254, 392, 492, C.panel, C.line);
  label('AGENT CONTRACT', 100, 304);
  text('Commit Agent', 100, 370, 36, C.text, 600);
  text('Allowed tools', 100, 438, 24, C.muted);
  rect(100, 466, 320, 64, C.raised, C.blue, 8);
  text('git_commit', 120, 507, 25, C.blue, 400, true);
  text('1 capability', 100, 598, 24, C.text);
  text('No file deletion access', 100, 641, 22, C.muted);
  rect(498, 254, 878, 492, C.panel, color);
  label(deny ? 'REQUEST OUTSIDE SCOPE' : 'REQUEST WITHIN SCOPE', 538, 304, color);
  text(deny ? 'file_delete' : 'git_commit', 538, 394, 42, C.text, 500, true);
  text(deny ? 'example-database.db' : '"Add API rate limiter"', 538, 450, 26, C.muted, 400, true);
  rect(538, 510, 798, 96, C.raised, null, 12);
  text(deny ? 'Blocked by the allowlist' : 'Allowed by the agent contract', 566, 570, 32, color, 600);
  text(deny ? 'Permission is checked before execution.' : 'The agent has the capability it needs.', 538, 690, 24, C.muted);
}
const editSteps = ['Transcriber', 'Analyzer', 'Cut Generator', 'Asset Generator', 'Audio Processor', 'Editor', 'Renderer'];
function editing(t, duration) {
  base('A production process, beyond code.', 'Seven focused roles. One reusable editing pipeline.', '08');
  const phase = t / duration;
  const active = phase > 0.78 ? 6 : Math.min(6, Math.floor((phase / 0.78) * 7));
  editSteps.forEach((s, i) => {
    const x = 64 + i * 188;
    rect(x, 246, 176, 78, C.panel, active === i ? C.blue : C.line, 10);
    text(s, x + 12, 291, 18, active === i ? C.text : C.muted, 500);
  });
  rect(64, 360, 570, 402, C.panel, C.line);
  const wave = (Math.sin(phase * 2 * Math.PI) + 1) / 2;
  rect(94, 390, 510, 310, C.raised, null, 12);
  const radius = 55 + wave * 35;
  ctx.beginPath();
  ctx.arc(350, 530, radius, 0, Math.PI * 2);
  ctx.fillStyle = C.accent;
  ctx.fill();
  text('MAKE THE PROCESS YOURS', 128, 652, 21, C.text, 500, true);
  label(phase > 0.78 ? 'MOTION OUTPUT PREVIEW' : 'ILLUSTRATIVE EDIT PREVIEW', 94, 738);
  rect(668, 360, 708, 402, C.panel, C.line);
  label('TIMELINE / 00:12', 702, 408);
  ['Picture', 'Motion', 'Audio'].forEach((s, i) => {
    text(s, 702, 470 + i * 86, 20, C.muted);
    for (let j = 0; j < 4; j++) rect(808 + j * 128, 434 + i * 86, 112, 56, i === 1 ? C.accent : C.raised, null, 6);
  });
  for (let i = 0; i < 70; i++) {
    const h = 6 + Math.abs(Math.sin(i * 1.83)) * 22;
    line(814 + i * 7.1, 634 - h / 2, 814 + i * 7.1, 634 + h / 2, C.blue, 2);
  }
  const x = 808 + phase * 496;
  line(x, 424, x, 682, C.text, 2);
  text(phase > 0.78 ? 'A shareable sequence, ready to adapt.' : 'Each output becomes the next step’s input.', 702, 738, 21, C.muted);
}
const scenes = [
  ['section-01-hero', 10, flow],
  ['section-03-agencies', 14, (t, d) => flow(t, d, true)],
  ['section-04-visibility', 10, visibility],
  ['section-05-permissions', 8, permissions],
  ['section-08-remotion', 12, editing],
];
const selected = process.argv[2];
const manifests = [];
async function command(args) {
  const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  const [code] = await once(p, 'exit');
  if (code !== 0) throw new Error(`ffmpeg exited ${code}`);
}
for (const [slug, duration, render] of scenes) {
  if (selected && selected !== slug) continue;
  console.log(`Rendering ${slug} (${duration}s @ ${fps}fps)`);
  const file = resolve(output, slug);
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
  render(0, duration);
  const firstPose = createCanvas(W, H);
  firstPose.getContext('2d').drawImage(canvas, 0, 0);
  for (let frame = 0; frame < duration * fps; frame++) {
    // The final half second returns to the first pose, including a two-second output hold in scene 08.
    const t = frame / fps;
    render(t, duration);
    if (t > duration - 0.5) {
      ctx.save();
      ctx.resetTransform();
      ctx.globalAlpha = smooth((t - duration + 0.5) / (0.5 - 1 / fps));
      ctx.drawImage(firstPose, 0, 0);
      ctx.restore();
    }
    if (frame === Math.floor(duration * fps * (slug === 'section-08-remotion' ? 0.83 : 0.68))) {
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
  const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const record = {
    slug,
    source: 'scripted motion illustration',
    generator: 'src/infrastructure/repo/scripts/website/render-motion.mjs',
    width: W,
    height: H,
    fps,
    duration,
    sha256: { mp4: sha(`${file}.mp4`), webm: sha(`${file}.webm`), png: sha(`${file}.png`), webp: sha(`${file}.webp`) },
  };
  writeFileSync(`${file}.json`, `${JSON.stringify(record, null, 2)}\n`);
  manifests.push(record);
  console.log(`Finished ${slug}`);
}
