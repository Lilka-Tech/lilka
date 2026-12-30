import { existsSync, readFileSync } from 'node:fs';

const root = 'dist/website';
for (const file of [
  'index.html',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'legal/CLA.md',
  'legal/contributor-agreement.json',
  'assets/fonts/Oswald-latin-500.woff2',
  'assets/fonts/Oswald-latin-600.woff2',
  'assets/fonts/Oswald-latin-700.woff2',
  'assets/fonts/DMSans-latin-400.woff2',
  'assets/fonts/DMSans-latin-500.woff2',
  'assets/fonts/DMSans-latin-600.woff2',
  'assets/fonts/DMMono-Regular.ttf',
  'images/lilka-icon.png',
  'images/lilka-lines-current.png',
  'images/lilka-lines-current.webp',
  'images/lilka-workflow-current.png',
  'images/lilka-workflow-current.webp',
  'images/lilka-hooks-current.png',
  'images/lilka-hooks-current.webp',
  'images/lilka-git-diff-current.png',
  'images/lilka-git-diff-current.webp',
])
  if (!existsSync(`${root}/${file}`)) throw new Error(`Missing bundled ${file}`);
for (const scene of ['transparency', 'context', 'agencies', 'permissions'])
  for (const ext of ['mp4', 'webm', 'jpg', 'json']) if (!existsSync(`${root}/assets/tours/${scene}.${ext}`)) throw new Error(`Missing tour ${scene}.${ext}`);
const indexHtml = readFileSync(`${root}/index.html`, 'utf8');
if (!indexHtml.includes('Lilka | Um sistema vivo para trabalho real')) throw new Error('SEO title missing');
if (!indexHtml.includes('rel="canonical"')) throw new Error('Canonical link missing from index.html');
const robots = readFileSync(`${root}/robots.txt`, 'utf8');
if (!robots.includes('Sitemap: https://lilka.tech/sitemap.xml')) throw new Error('robots.txt sitemap reference missing');
const sitemap = readFileSync(`${root}/sitemap.xml`, 'utf8');
if (!sitemap.includes('<loc>https://lilka.tech/</loc>')) throw new Error('sitemap.xml homepage entry missing');
console.log('Website HTML, SEO files, legal documents, fonts and all product tours are bundled.');
