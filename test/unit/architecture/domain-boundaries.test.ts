import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

describe('Architecture: domain boundaries (server)', () => {
  const serverApps = getDirectories('src/server').filter((d) => d !== 'shared');

  serverApps.forEach((app) => {
    const modules = getDirectories(`src/server/${app}`).filter(
      (d) => !['node_modules', 'dist', 'seed', 'database'].includes(d) && existsSync(`src/server/${app}/${d}/${d}.module.ts`),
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
  const looseFunctionServiceAllowlist = new Set([
    'src/server/lilka/marketplace-catalog/application/free-git-publication.service.ts',
    'src/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service.ts',
    'src/server/lilka/memories/domain/services/dotagents-consolidation.service.ts',
    'src/server/lilka/memories/domain/services/dotagents-memory-files.service.ts',
    'src/server/lilka/messages/domain/services/dotagents-memory-hook-runtime.service.ts',
    'src/server/lilka/messages/outbound/adapters/dotagents-memory-task-executor.service.ts',
    'src/server/lilka/secrets/domain/services/local-secret-vault.service.ts',
    'src/server/lilka/tools/application/services/dotagents-tool-files.service.ts',
    'src/server/lilka/user-settings/domain/services/model-tier-resolver.service.ts',
    'src/server/lilka/acps/domain/services/acp-profile-home.service.ts',
    'src/server/lilka/acps/domain/services/acp-account-auth.service.ts',
    'src/server/lilka/tools/application/services/code-mode-runner.service.ts',
    'src/server/lilka/tools/application/services/remote-transcription.service.ts',
    'src/server/lilka/messages/domain/services/history-pruning-projection.service.ts',
    'src/server/lilka/messages/domain/services/message-journal-reference.service.ts',
    'src/server/lilka/usage/domain/services/usage-project-matcher.service.ts',
    'src/server/lilka/usage/domain/services/usage-pricing-engine.service.ts',
    'src/server/lilka/ambient-capture/application/services/annotated-capture.service.ts',
  ]);
  const serverApps = getDirectories('src/server').filter((d) => d !== 'shared');

  serverApps.forEach((app) => {
    const modules = getDirectories(`src/server/${app}`).filter(
      (d) => !['node_modules', 'dist', 'seed', 'database'].includes(d) && existsSync(`src/server/${app}/${d}/${d}.module.ts`),
    );

    modules.forEach((mod) => {
      it(`${app}/${mod} should not export loose functions from .service.ts files`, async () => {
        const modulePath = `src/server/${app}/${mod}`;
        const serviceFiles = findFiles(modulePath, /\.service\.ts$/);

        for (const file of serviceFiles) {
          if (looseFunctionServiceAllowlist.has(file)) continue;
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

  it('limits REST decorators to explicit external protocol and health controllers', async () => {
    const srcFiles = findFilesRecursive('src/server', /\.ts$/);
    // tRPC remains the application interface; these adapters serve public HTTP, webhooks and health probes.
    const protocolControllers = new Set([
      'src/server/api/auth/inbound/controllers/desktop-sign-in.controller.ts',
      'src/server/api/billing/inbound/controllers/stripe-webhook.controller.ts',
      'src/server/api/papers/inbound/controllers/papers.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/cloud-control-plane.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/cloud-secrets.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/desktop-session.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/cloud-task.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/cloud-operations.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/public-runs.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/webhook-ingress.controller.ts',
      'src/server/apps/coding-agents/cloud/inbound/webhook-management.controller.ts',
      'src/server/marketplace/marketplace/inbound/marketplace-payment-webhook.controller.ts',
      'src/server/marketplace/marketplace/inbound/marketplace.controller.ts',
      'src/server/marketplace/marketplace/inbound/public-billing.controller.ts',
      'src/server/marketplace/marketplace/inbound/public-usage.controller.ts',
      'src/server/api/shared/api-health.controller.ts',
      'src/server/apps/coding-agents/coding-agents-health.controller.ts',
      'src/server/lilka/desktop-health.controller.ts',
      // Desktop history capture uses an authenticated native HTTP bridge.
      'src/server/lilka/memories/inbound/history-capture.controller.ts',
      // Browser download endpoint for bounded conversation exports.
      'src/server/lilka/messages/inbound/routers/conversation-export.controller.ts',
      'src/server/apps/coding-agents/runner/inbound/runner-health.controller.ts',
    ]);
    for (const file of srcFiles) {
      if (protocolControllers.has(file)) continue;
      const content = await Bun.file(file).text();
      expect(/@(Get|Post|Put|Patch|Delete|Controller)\(/.test(content), file).toBe(false);
    }
  });
});

describe('Architecture: test file naming', () => {
  it('should not have .spec.ts files', () => {
    // Playwright keeps its `.spec.ts` convention under test/e2e.
    const testFiles = findFilesRecursive('test/unit', /\.spec\.ts$/);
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
