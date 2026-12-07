/**
 * Validates the checked-in product tours against their metadata: provenance, hashes, size budget
 * and (unless --integrity-only) codec, dimensions and duration via ffprobe.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { scenes } from './scenes.mjs';

const root = resolve('src/client/website/public/assets/tours');
const integrityOnly = process.argv.includes('--integrity-only');
const budgetBytes = 4 * 1024 * 1024;
const errors = [];

for (const scene of Object.keys(scenes)) {
  try {
    const metadata = JSON.parse(readFileSync(resolve(root, `${scene}.json`), 'utf8'));
    if (metadata.source !== 'real UI screencast' || metadata.generator !== 'src/infrastructure/repo/scripts/website/tours/record.mjs')
      throw new Error('incorrect provenance');
    if (!(metadata.durationSeconds >= 6 && metadata.durationSeconds <= 30)) throw new Error(`duration ${metadata.durationSeconds}s outside 6–30 s`);
    for (const [kind, ext] of [
      ['mp4', 'mp4'],
      ['webm', 'webm'],
      ['poster', 'jpg'],
    ]) {
      const file = resolve(root, `${scene}.${ext}`);
      if (!existsSync(file)) throw new Error(`${ext}: missing`);
      const bytes = readFileSync(file);
      if (createHash('sha256').update(bytes).digest('hex') !== metadata.sha256[kind]) throw new Error(`${ext}: hash mismatch`);
      if (statSync(file).size > budgetBytes) throw new Error(`${ext}: exceeds 4 MiB budget`);
      if (integrityOnly || kind === 'poster') continue;
      const probe = spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8', timeout: 15000 });
      if (probe.status !== 0) throw new Error(`${ext}: ffprobe failed`);
      const data = JSON.parse(probe.stdout);
      const video = data.streams.find((stream) => stream.codec_type === 'video');
      if (video?.width !== 2880 || video?.height !== 1800) throw new Error(`${ext}: expected 2880×1800`);
      if (video.codec_name !== (ext === 'mp4' ? 'h264' : 'vp9')) throw new Error(`${ext}: incorrect codec`);
      if (Math.abs(Number(data.format.duration) - metadata.durationSeconds) > 0.5) throw new Error(`${ext}: duration differs from metadata`);
      if (data.streams.some((stream) => stream.codec_type === 'audio')) throw new Error(`${ext}: unexpected audio`);
    }
    console.log(`PASS ${scene}: ${metadata.durationSeconds}s${integrityOnly ? ', hashes and budget verified' : ', 2880×1800 h264/vp9 verified'}`);
  } catch (error) {
    errors.push(`${scene}: ${error.message}`);
  }
}

if (!existsSync(resolve('src/client/website/copy/run-ledger.generated.ts'))) errors.push('run ledger: src/client/website/copy/run-ledger.generated.ts missing');

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
