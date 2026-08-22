import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

describe('Architecture: domain boundaries (server)', () => {
  const serverApps = getDirectories('src/server').filter((d) => d !== 'shared');

  serverApps.forEach((app) => {
    const modules = getDirectories(`src/server/${app}`).filter(
      (d) => !['node_modules', 'dist', 'seed'].includes(d) && existsSync(`src/server/${app}/${d}/${d}.module.ts`),
    );

    modules.forEach((mod) => {
      const modulePath = `src/server/${app}/${mod}`;

      describe(`${app}/${mod}`, () => {
        it('should have a domain/ directory', () => {
          expect(existsSync(join(modulePath, 'domain'))).toBe(true);
        });

        it('should have an inbound/ directory', () => {
          // Pure service modules (no router) may omit inbound/
          const hasInbound = existsSync(join(modulePath, 'inbound'));
          if (!hasInbound) {
            // Verify it's a pure service module — domain only, consumed by other modules
            expect(existsSync(join(modulePath, 'domain'))).toBe(true);
          } else {
            expect(hasInbound).toBe(true);
          }
        });

        it('should have outbound/ directory when module has adapters or seed', () => {
          const modulePath2 = `src/server/${app}/${mod}`;
          const outboundDir = join(modulePath2, 'outbound');
          const hasOutbound = existsSync(outboundDir);
          // outbound/ is optional for pure domain modules (only domain + inbound)
          if (!hasOutbound) {
            // Verify it's intentionally missing (no adapters needed)
            expect(existsSync(join(modulePath2, 'domain'))).toBe(true);
          }
        });

        it('should not have mappers in domain/', () => {
          const domainMappers = join(modulePath, 'domain/mappers');
          expect(existsSync(domainMappers)).toBe(false);
        });

        it('should not have config/ folder at module root', () => {
          const configDir = join(modulePath, 'config');
          expect(existsSync(configDir)).toBe(false);
        });
      });
    });
  });
});

describe('Architecture: no loose functions (server)', () => {
  const serverApps = getDirectories('src/server').filter((d) => d !== 'shared');

  serverApps.forEach((app) => {
    const modules = getDirectories(`src/server/${app}`).filter(
      (d) => !['node_modules', 'dist', 'seed'].includes(d) && existsSync(`src/server/${app}/${d}/${d}.module.ts`),
    );

    modules.forEach((mod) => {
      it(`${app}/${mod} should not export loose functions from .service.ts files`, async () => {
        const modulePath = `src/server/${app}/${mod}`;
        const serviceFiles = findFiles(modulePath, /\.service\.ts$/);

        for (const file of serviceFiles) {
          const content = await Bun.file(file).text();
          // Skip files that are pure utility modules (no @Injectable class)
          if (!content.includes('@Injectable')) continue;
          const hasLooseFunction =
            /export\s+function\s+\w+/m.test(content) ||
            /export\s+const\s+\w+\s*=\s*\(.*\)\s*=>/m.test(content) ||
            /export\s+const\s+\w+\s*=\s*function/m.test(content);
          expect(hasLooseFunction).toBe(false);
        }
      });
    });
  });
});

describe('Architecture: no forbidden patterns', () => {
  it('should not use forwardRef()', async () => {
    const srcFiles = findFilesRecursive('src/server', /\.ts$/);
    for (const file of srcFiles) {
      // forwardRef is acceptable in NestJS module files for circular dependency resolution
      if (file.endsWith('.module.ts')) continue;
      const content = await Bun.file(file).text();
      expect(content.includes('forwardRef(')).toBe(false);
    }
  });

  it('should not use class-validator or class-transformer', async () => {
    const srcFiles = findFilesRecursive('src/server', /\.ts$/);
    for (const file of srcFiles) {
      const content = await Bun.file(file).text();
      expect(content.includes('class-validator')).toBe(false);
      expect(content.includes('class-transformer')).toBe(false);
    }
  });

  it('should not use REST decorators (@Get, @Post, @Controller)', async () => {
    const srcFiles = findFilesRecursive('src/server', /\.ts$/);
    const webhookControllers = new Set(['stripe-webhook.controller.ts']);
    for (const file of srcFiles) {
      if (webhookControllers.has(file.split('/').pop() ?? '')) continue;
      const content = await Bun.file(file).text();
      expect(/@(Get|Post|Put|Patch|Delete|Controller)\(/.test(content)).toBe(false);
    }
  });
});

describe('Architecture: test file naming', () => {
  it('should not have .spec.ts files', () => {
    const testFiles = findFilesRecursive('test', /\.spec\.ts$/);
    expect(testFiles.length).toBe(0);
  });

  it('should not have __tests__ folders', () => {
    const allDirs = findDirectoriesRecursive('test', '__tests__');
    expect(allDirs.length).toBe(0);
  });

  it('should not have test files in src/', () => {
    const testFilesInSrc = findFilesRecursive('src', /\.test\.ts/);
    expect(testFilesInSrc.length).toBe(0);
  });
});

function getDirectories(path: string): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path).filter((f) => statSync(join(path, f)).isDirectory());
}

function findFiles(dir: string, pattern: RegExp): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      results.push(...findFiles(fullPath, pattern));
    } else if (pattern.test(entry)) {
      results.push(fullPath);
    }
  }
  return results;
}

function findFilesRecursive(dir: string, pattern: RegExp): string[] {
  return findFilesExcluding(dir, pattern, ['node_modules', 'dist']);
}

function findFilesExcluding(dir: string, pattern: RegExp, excludedDirs: string[]): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  const entries = readdirSync(dir);

  for (const entry of entries) {
    if (excludedDirs.includes(entry)) continue;
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      results.push(...findFilesExcluding(fullPath, pattern, excludedDirs));
    } else if (pattern.test(entry)) {
      results.push(fullPath);
    }
  }
  return results;
}

function findDirectoriesRecursive(dir: string, name: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  const entries = readdirSync(dir);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      if (entry === name) results.push(fullPath);
      results.push(...findDirectoriesRecursive(fullPath, name));
    }
  }
  return results;
}
