import { expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Icon adaptability guard: UI glyphs must come from the Icon atom
// (components/atoms/Icon), whose registry is the single place an icon theme or
// a redesign changes. Importing an icon library in a feature bypasses it.
const ALLOWED = new Set([
  // EmptyState's public API accepts a lucide component as well as an IconName.
  'components/ui/empty-state.tsx',
  // The Icon atom registry is the single owner of the icon library.
  'components/atoms/Icon/iconMap.ts',
]);

// Vendor UI primitives (AI Elements, AgentPrism) live in components/vendor/ so
// upstream registry updates stay drop-in without hand-patching every file.
const ALLOWED_PREFIXES = ['components/vendor/'];

const CLIENT_ROOT = path.resolve(import.meta.dir, '../../../../src/client/lilka');

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) acc.push(full);
  }
  return acc;
}

it('features never import an icon library directly', () => {
  const offenders = walk(CLIENT_ROOT)
    .map((file) => ({ file, relative: path.relative(CLIENT_ROOT, file) }))
    .filter(
      ({ file, relative }) =>
        !ALLOWED.has(relative) &&
        !ALLOWED_PREFIXES.some((prefix) => relative.startsWith(prefix)) &&
        /from ['"]lucide-react['"]/.test(readFileSync(file, 'utf8')),
    )
    .map(({ relative }) => relative);
  expect(offenders).toEqual([]);
});
