import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('src/client/website/public/assets/motion');
const scenes = [
  ['section-01-hero', 10],
  ['section-03-agencies', 12],
  ['section-04-visibility', 10],
  ['section-05-permissions', 8],
];
const integrityOnly = process.argv.includes('--integrity-only');
const errors = [];
for (const [slug, duration] of scenes) {
  try {
    const metadata = JSON.parse(readFileSync(resolve(root, `${slug}.json`), 'utf8'));
    const allowedSources = ['product tour', 'scripted motion illustration'];
    const allowedGenerators = ['scripts/website/render-product-tour.mjs', 'scripts/website/render-motion.mjs'];
    if (!allowedSources.includes(metadata.source) || !allowedGenerators.includes(metadata.generator)) throw new Error('incorrect provenance');
    for (const ext of ['mp4', 'webm', 'png', 'webp']) {
      const file = resolve(root, `${slug}.${ext}`);
      const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
      if (hash !== metadata.sha256[ext]) throw new Error(`${ext}: hash mismatch`);
      if (statSync(file).size > 8 * 1024 * 1024) throw new Error(`${ext}: exceeds 8 MiB budget`);
      if (integrityOnly) continue;
      const probe = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8', timeout: 15000 });
      if (probe.status !== 0) throw new Error(`${ext}: ffprobe failed`);
      const data = JSON.parse(probe.stdout),
        video = data.streams.find((stream) => stream.codec_type === 'video');
      if (video?.width !== 2880 || video?.height !== 1800) throw new Error(`${ext}: incorrect dimensions`);
      if (['mp4', 'webm'].includes(ext)) {
        if (video.codec_name !== (ext === 'mp4' ? 'h264' : 'vp9')) throw new Error(`${ext}: incorrect codec`);
        const [n, d] = video.avg_frame_rate.split('/').map(Number);
        if (Math.abs(n / d - 60) > 0.01 || Math.abs(Number(data.format.duration) - duration) > 0.1) throw new Error(`${ext}: incorrect fps or duration`);
        if (data.streams.some((stream) => stream.codec_type === 'audio')) throw new Error(`${ext}: unexpected audio`);
      }
    }
    console.log(`PASS ${slug}: ${integrityOnly ? 'verified hashes and size budgets' : `2880x1800 / 60fps / ${duration}s / verified hashes`}`);
  } catch (error) {
    errors.push(`${slug}: ${error.message}`);
  }
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
