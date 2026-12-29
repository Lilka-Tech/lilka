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

function findMatchingBraceEnd(src: string, bodyStart: number): number {
  let depth = 1;
  let cursor = bodyStart;
  while (cursor < src.length && depth > 0) {
    const ch = src[cursor];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    cursor++;
  }
  return cursor - 1;
}

function extractDecoratedClassConstructors(src: string): string[] {
  const ctors: string[] = [];
  const decoratorPattern = /@(?:Injectable|Router|Controller)\s*\([^)]*\)/g;
  for (const match of src.matchAll(decoratorPattern)) {
    const afterStart = (match.index ?? 0) + match[0].length;
    const classHeader = src.slice(afterStart).match(/^\s*(?:@[\w.]+\s*\([^)]*\)\s*)*(?:export\s+)?(?:abstract\s+)?class\s+\w+[^{]*\{/);
    if (!classHeader || classHeader.index === undefined) continue;
    const bodyStart = afterStart + classHeader.index + classHeader[0].length;
    const ctorMatch = src.slice(bodyStart, findMatchingBraceEnd(src, bodyStart)).match(/\bconstructor\s*\(([\s\S]*?)\)\s*\{/);
    if (ctorMatch) ctors.push(ctorMatch[1]);
  }
  return ctors;
}

describe('NestJS DI runtime metadata guardrail', () => {
  it('never uses type-only imports for constructor-injected NestJS dependencies without explicit @Inject tokens', () => {
    const serverRoot = join(process.cwd(), 'src', 'server');
    const files = collectServerTsFiles(serverRoot);
    const violations: string[] = [];

    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      if (!/@(?:Injectable|Router|Controller)\s*\(/.test(src)) continue;
      const ctors = extractDecoratedClassConstructors(src);
      if (ctors.length === 0) continue;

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
      for (const ctor of ctors) {
        for (const param of ctor.split(',')) {
          const clean = param.trim();
          if (!clean) continue;
          if (/@Inject(?:Repository|DataSource|PinoLogger)?\s*\(/.test(clean)) continue;
          const typeMatch = clean.match(/:\s*([A-Z][A-Za-z0-9_]*)/);
          if (typeMatch && typeOnly.has(typeMatch[1])) {
            hits.push(typeMatch[1]);
          }
        }
      }

      if (hits.length > 0) {
        violations.push(`${file.replace(`${process.cwd()}/`, '')}: ${hits.join(', ')}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
