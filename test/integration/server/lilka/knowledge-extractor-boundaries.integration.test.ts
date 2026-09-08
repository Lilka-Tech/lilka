import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';

let root: string;
let extractor: KnowledgeSourceExtractorService;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-extract-boundaries-'));
  extractor = new KnowledgeSourceExtractorService({ query: async () => [{ localFolderPath: root }] } as never, {} as never);
});
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});
const extract = (name: string) => extractor.extract({ sourceType: 'file', uri: name, labId: 'lab' } as never);
test('rejects invalid UTF-8 rather than publishing replacement characters', async () => {
  await writeFile(join(root, 'invalid.txt'), Buffer.from([0x61, 0xc3, 0x28]));
  await expect(extract('invalid.txt')).rejects.toThrow();
});
test('limits expanded Office documents even when the compressed file is small', async () => {
  const zip = new JSZip();
  zip.file('word/document.xml', '<document>' + 'x'.repeat(26 * 1024 * 1024) + '</document>');
  await writeFile(join(root, 'expanded.docx'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  await expect(extract('expanded.docx')).rejects.toThrow('25 MiB');
});
test('extracts numbered slides in presentation order', async () => {
  const zip = new JSZip();
  for (const n of [1, 2, 10]) zip.file(`ppt/slides/slide${n}.xml`, `<slide>SLIDE_${n}_END</slide>`);
  await writeFile(join(root, 'slides.pptx'), await zip.generateAsync({ type: 'nodebuffer' }));
  const result = await extract('slides.pptx');
  expect(result.content.indexOf('SLIDE_2_END')).toBeLessThan(result.content.indexOf('SLIDE_10_END'));
});

async function repository(name: string) {
  const folder = join(root, name);
  await mkdir(folder);
  const init = Bun.spawnSync(['git', 'init', '--quiet', folder]);
  expect(init.exitCode).toBe(0);
  return folder;
}
const extractRepo = (uri: string) => extractor.extract({ sourceType: 'repository', uri, labId: 'lab' } as never);
test('rejects repository file-count and byte limits explicitly instead of silently dropping eligible files', async () => {
  const folder = await repository('many-files');
  for (let offset = 0; offset < 2001; offset += 50)
    await Promise.all(Array.from({ length: Math.min(50, 2001 - offset) }, (_, n) => writeFile(join(folder, `${offset + n}.txt`), 'marker')));
  await expect(extractRepo(folder).then(() => undefined)).rejects.toThrow('2000');
}, 15000);
test('rejects an oversized eligible repository file', async () => {
  const large = await repository('large-file');
  await writeFile(join(large, 'large.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  await expect(extractRepo(large).then(() => undefined)).rejects.toThrow('2 MiB');
});
test('rejects a repository above the total byte budget', async () => {
  const total = await repository('large-total');
  for (let i = 0; i < 14; i++) await writeFile(join(total, `${i}.txt`), 'x'.repeat(2 * 1024 * 1024));
  await expect(extractRepo(total).then(() => undefined)).rejects.toThrow('25 MiB');
}, 15000);
test('rejects repository symlinks outside the selected worktree and direct paths outside the project', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'lilka-knowledge-outside-'));
  try {
    const target = join(outside, 'private.txt');
    await writeFile(target, 'PRIVATE_DO_NOT_READ');
    const folder = await repository('symlink');
    await symlink(target, join(folder, 'escape.txt'));
    await expect(extractRepo(folder).then(() => undefined)).rejects.toThrow('escapes');
    await expect(extractor.extract({ sourceType: 'file', uri: target, labId: 'lab' } as never)).rejects.toThrow('escapes');
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
test('rejects PDFs above the supported page limit without publishing a truncated document', async () => {
  const count = 501;
  const stream = 'BT /F1 12 Tf 72 720 Td (PAGE_LIMIT) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${i + 5} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ...Array.from({ length: count }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [i, value] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${value}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n')
      .join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  await writeFile(join(root, 'many-pages.pdf'), pdf);
  await expect(extract('many-pages.pdf').then(() => undefined)).rejects.toThrow('500');
}, 15000);

test('reads valid repositories with spaces, Unicode and newlines in file names', async () => {
  const folder = await repository('valid-repo');
  await writeFile(join(folder, 'nome á com espaço\nlinha.txt'), 'REPO_VALID_7391');
  const result = await extractRepo(folder);
  expect(result.metadata.fileCount).toBe(1);
  expect(result.content).toContain('REPO_VALID_7391');
});

test('reports the missing local OCR dependency clearly', async () => {
  await writeFile(join(root, 'ocr.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const previous = process.env.PATH;
  process.env.PATH = root;
  try {
    await expect(extract('ocr.png')).rejects.toThrow('Local OCR requires Tesseract');
  } finally {
    process.env.PATH = previous;
  }
});
