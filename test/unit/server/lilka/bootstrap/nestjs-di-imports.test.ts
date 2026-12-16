import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function collectServerTsFiles(root: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'dist' || entry.name === 'node_modules') continue;
    const full = join(root, entry.name);
    if (entry.isDirectory()) results.push(...collectServerTsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) results.push(full);
  }
  return results;
}

describe('NestJS DI runtime metadata guardrail', () => {
  it('never uses type-only imports for constructor-injected NestJS dependencies without explicit @Inject tokens', () => {
    const serverRoot = join(process.cwd(), 'src', 'server');
    const files = collectServerTsFiles(serverRoot);
    const violations: string[] = [];

    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      if (!/@(?:Injectable|Router|Controller)\s*\(/.test(src)) continue;
      const ctorMatch = src.match(/constructor\s*\(([\s\S]*?)\)\s*\{/);
      if (!ctorMatch) continue;
      const ctor = ctorMatch[1];

      const typeOnly = new Set<string>();
      for (const match of src.matchAll(/^import\s+type\s+\{([^}]+)\}\s+from\s+/gm)) {
        for (const part of match[1].split(',')) {
          const name = part
            .trim()
            .split(/\s+as\s+/)
            .pop()
            ?.trim();
          if (name) typeOnly.add(name);
        }
      }
      for (const match of src.matchAll(/^import\s+\{([^}]+)\}\s+from\s+/gm)) {
        for (const part of match[1].split(',')) {
          const trimmed = part.trim();
          if (trimmed.startsWith('type ')) {
            const name = trimmed
              .slice(5)
              .trim()
              .split(/\s+as\s+/)
              .pop()
              ?.trim();
            if (name) typeOnly.add(name);
          }
        }
      }

      const hits: string[] = [];
      for (const param of ctor.split(',')) {
        const clean = param.trim();
        if (!clean) continue;
        if (/@Inject(?:Repository|DataSource|PinoLogger)?\s*\(/.test(clean)) continue;
        const typeMatch = clean.match(/:\s*([A-Z][A-Za-z0-9_]*)/);
        if (typeMatch && typeOnly.has(typeMatch[1])) {
          hits.push(typeMatch[1]);
        }
      }

      if (hits.length > 0) {
        violations.push(`${file.replace(`${process.cwd()}/`, '')}: ${hits.join(', ')}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
