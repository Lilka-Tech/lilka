import { existsSync, readFileSync } from 'node:fs';

const root = 'dist/website';
for (const file of [
  'index.html',
  'legal/CLA.md',
  'legal/contributor-agreement.json',
  'assets/fonts/Inter.ttf',
  'assets/diagrams/section-02-problem.svg',
  'assets/diagrams/section-06-sharing.svg',
  'assets/diagrams/section-07-local-cloud.svg',
])
  if (!existsSync(`${root}/${file}`)) throw new Error(`Missing bundled ${file}`);
for (const slug of ['section-01-hero', 'section-03-agencias', 'section-04-visibility', 'section-05-permissions', 'section-08-remotion'])
  for (const ext of ['mp4', 'webm', 'webp', 'png']) if (!existsSync(`${root}/assets/motion/${slug}.${ext}`)) throw new Error(`Missing ${slug}.${ext}`);
if (!readFileSync(`${root}/index.html`, 'utf8').includes('Your agent needs a process')) throw new Error('SEO title missing');
console.log('Website HTML, legal documents, fonts and all motion variants are bundled.');
