import { existsSync, readFileSync } from 'node:fs';

const root = 'dist/website';
const requiredImages = [
  'lilka-lines-current',
  'lilka-workflow-current',
  'lilka-hooks-current',
  'lilka-git-diff-current',
  'lilka-workspace-current',
  'lilka-knowledge-current',
  'lilka-models-current',
  'lilka-ambient-current',
];

for (const file of [
  'index.html',
  'robots.txt',
  'sitemap.xml',
  'legal/CLA.md',
  'legal/contributor-agreement.json',
  'assets/fonts/Oswald-latin-600.woff2',
  'assets/fonts/DMSans-latin-400.woff2',
  'assets/fonts/DMMono-Regular.ttf',
  ...requiredImages.flatMap((name) => [`images/${name}.png`, `images/${name}.webp`]),
]) {
  if (!existsSync(`${root}/${file}`)) throw new Error(`Missing bundled ${file}`);
}

const indexHtml = readFileSync(`${root}/index.html`, 'utf8');
if (!indexHtml.includes('Lilka | Transparent AI workspace with process as rules')) throw new Error('SEO title missing');
if (!indexHtml.includes('rel="canonical"')) throw new Error('Canonical link missing from index.html');
if (!indexHtml.includes('hreflang="pt-BR"')) throw new Error('pt-BR hreflang link missing from index.html');

const robots = readFileSync(`${root}/robots.txt`, 'utf8');
if (!robots.includes('Sitemap: https://lilka.tech/sitemap.xml')) throw new Error('robots.txt sitemap reference missing');

const sitemap = readFileSync(`${root}/sitemap.xml`, 'utf8');
if (!sitemap.includes('<loc>https://lilka.tech</loc>')) throw new Error('sitemap.xml EN homepage entry missing');
if (!sitemap.includes('<loc>https://lilka.tech/pt</loc>')) throw new Error('sitemap.xml PT-BR homepage entry missing');

console.log('Website HTML, bilingual SEO, legal documents, offline fonts, and all 8 real screenshot pairs are bundled.');
