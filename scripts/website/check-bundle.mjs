import { existsSync, readFileSync } from 'node:fs';

const root = 'dist/website';
for (const file of [
  'index.html',
  'robots.txt',
  'sitemap.xml',
  'legal/CLA.md',
  'legal/contributor-agreement.json',
  'assets/fonts/Inter.ttf',
  'assets/diagrams/section-02-problem.svg',
  'assets/diagrams/section-06-sharing.svg',
  'assets/diagrams/section-07-local-cloud.svg',
])
  if (!existsSync(`${root}/${file}`)) throw new Error(`Missing bundled ${file}`);
for (const slug of ['section-01-hero', 'section-03-agencies', 'section-04-visibility', 'section-05-permissions', 'section-08-remotion'])
  for (const ext of ['mp4', 'webm', 'webp', 'png']) if (!existsSync(`${root}/assets/motion/${slug}.${ext}`)) throw new Error(`Missing ${slug}.${ext}`);
const indexHtml = readFileSync(`${root}/index.html`, 'utf8');
if (!indexHtml.includes('Your agent needs a process')) throw new Error('SEO title missing');
if (!indexHtml.includes('rel="canonical"')) throw new Error('Canonical link missing from index.html');
const robots = readFileSync(`${root}/robots.txt`, 'utf8');
if (!robots.includes('Sitemap: https://lilka.tech/sitemap.xml')) throw new Error('robots.txt sitemap reference missing');
const sitemap = readFileSync(`${root}/sitemap.xml`, 'utf8');
if (!sitemap.includes('<loc>https://lilka.tech/</loc>')) throw new Error('sitemap.xml homepage entry missing');
console.log('Website HTML, SEO files, legal documents, fonts and all motion variants are bundled.');
