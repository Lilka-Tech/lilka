import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const storyboards = [
  'section-04-visibility',
  'section-03-agencies',
  'section-01-hero',
  'section-05-permissions',
];

const selected = process.argv[2];
const slugs = selected ? [selected] : storyboards;

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('node', selected ? ['scripts/website/capture-product-tours.mjs', selected] : ['scripts/website/capture-product-tours.mjs']);

for (const slug of slugs) {
  const storyboard = resolve('scripts/website/storyboards', `${slug}.json`);
  if (!existsSync(storyboard)) {
    console.error(`Missing storyboard ${storyboard}`);
    process.exit(1);
  }
  run('node', ['scripts/website/render-product-tour.mjs', storyboard]);
}

console.log('Website product tours captured and rendered.');
