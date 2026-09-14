import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const storyboards = [
  'section-04-visibility',
  'section-03-agencies',
  'section-01-hero',
  'section-05-permissions',
];

let rendered = 0;
for (const slug of storyboards) {
  const manifest = resolve('src/client/website/public/assets/tours', slug, 'frames', '.manifest');
  const storyboard = resolve('scripts/website/storyboards', `${slug}.json`);
  if (!existsSync(manifest)) {
    console.warn(`[render] skipping ${slug}: no captured frames (${manifest})`);
    continue;
  }
  const result = spawnSync('node', ['scripts/website/render-product-tour.mjs', storyboard], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
  rendered += 1;
}

if (rendered === 0) {
  console.warn('[render] no product tour frames found; falling back to scripted motion illustrations');
  const fallback = spawnSync('node', ['scripts/website/render-motion.mjs'], { stdio: 'inherit' });
  if (fallback.status !== 0) process.exit(fallback.status ?? 1);
} else if (rendered < storyboards.length) {
  console.warn(`[render] rendered ${rendered}/${storyboards.length} product tours`);
}
