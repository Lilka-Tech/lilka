/**
 * Normalizes generated tRPC artifacts so their output is deterministic.
 *
 * nestjs-trpc emits the named specifiers inside `import { ... } from "..."`
 * lines in a non-deterministic order between runs, which makes a byte-for-byte
 * `git diff` check flap. This post-processing step sorts the named imports in
 * each import statement alphabetically, yielding stable output regardless of
 * the generator's internal ordering. It only touches named-import specifier
 * ordering and never changes runtime behavior.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const NAMED_IMPORT = /^import \{([^}]*)\} from (".*");$/;

function normalizeNamedImports(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      const match = line.match(NAMED_IMPORT);
      if (!match) return line;
      const specifiers = match[1]
        .split(',')
        .map((specifier) => specifier.trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
      return `import { ${specifiers.join(', ')} } from ${match[2]};`;
    })
    .join('\n');
}

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('normalize-trpc: expected one or more file paths');
  process.exit(1);
}

for (const target of targets) {
  const original = readFileSync(target, 'utf8');
  const normalized = normalizeNamedImports(original);
  if (normalized !== original) writeFileSync(target, normalized);
}
