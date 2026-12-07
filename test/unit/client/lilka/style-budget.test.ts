import { expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Ratchet for the inline-style migration. These numbers may only go DOWN.
// When a migration lowers them, update the constant in the same commit.
// Anything that would raise them must use a token, a layout primitive
// (components/ui/layout.tsx) or a CSS module instead.
const INLINE_STYLE_BUDGET = 2171;
const INLINE_DECLARATION_BUDGET = 7006;
const COLOR_LITERAL_BUDGET = 125;

const CLIENT_ROOT = path.resolve(import.meta.dir, '../../../../src/client/lilka');

function walk(dir: string, filter: (file: string) => boolean, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, filter, acc);
    else if (filter(entry.name)) acc.push(full);
  }
  return acc;
}

const tsxFiles = () => walk(CLIENT_ROOT, (name) => name.endsWith('.tsx')).map((file) => ({ file, relative: path.relative(CLIENT_ROOT, file) }));
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;

it(`keeps inline styles within the ratchet (${INLINE_STYLE_BUDGET})`, () => {
  const perFile = tsxFiles()
    .map(({ file, relative }) => ({ relative, n: count(readFileSync(file, 'utf8'), /style=\{\{/g) }))
    .filter((entry) => entry.n > 0)
    .sort((a, b) => b.n - a.n);
  const total = perFile.reduce((sum, entry) => sum + entry.n, 0);
  const worst = perFile
    .slice(0, 10)
    .map((entry) => `${entry.relative}: ${entry.n}`)
    .join('\n');
  expect(total, `inline style budget exceeded (${total} > ${INLINE_STYLE_BUDGET}).\nTop offenders:\n${worst}`).toBeLessThanOrEqual(INLINE_STYLE_BUDGET);
});

it(`keeps inline declarations within the ratchet (${INLINE_DECLARATION_BUDGET})`, () => {
  let declarations = 0;
  for (const { file } of tsxFiles()) {
    const text = readFileSync(file, 'utf8');
    for (const block of text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) declarations += count(block[1], /[a-zA-Z]+:\s/g);
  }
  expect(declarations, `inline declaration budget exceeded (${declarations} > ${INLINE_DECLARATION_BUDGET})`).toBeLessThanOrEqual(INLINE_DECLARATION_BUDGET);
});

it(`keeps literal colors within the ratchet (${COLOR_LITERAL_BUDGET})`, () => {
  const offenders = tsxFiles()
    .map(({ file, relative }) => {
      const text = readFileSync(file, 'utf8');
      return { relative, n: count(text, /#[0-9a-fA-F]{3,8}\b/g) + count(text, /rgba?\(/g) + count(text, /oklch\(/g) };
    })
    .filter((entry) => entry.n > 0)
    .sort((a, b) => b.n - a.n);
  const total = offenders.reduce((sum, entry) => sum + entry.n, 0);
  const worst = offenders
    .slice(0, 10)
    .map((entry) => `${entry.relative}: ${entry.n}`)
    .join('\n');
  expect(total, `literal color budget exceeded (${total} > ${COLOR_LITERAL_BUDGET}).\nTop offenders:\n${worst}`).toBeLessThanOrEqual(COLOR_LITERAL_BUDGET);
});

it('shared primitives use tokens, never literal colors', () => {
  const shared = tsxFiles().filter(({ relative }) => relative.startsWith('components/ui/') || relative.startsWith('components/shells/'));
  const offenders = shared
    .map(({ file, relative }) => {
      const text = readFileSync(file, 'utf8');
      return { relative, n: count(text, /#[0-9a-fA-F]{3,8}\b/g) + count(text, /rgba?\(/g) + count(text, /oklch\(/g) };
    })
    .filter((entry) => entry.n > 0);
  expect(offenders).toEqual([]);
});
