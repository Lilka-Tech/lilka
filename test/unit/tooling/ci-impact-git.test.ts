import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changedFiles, classifyImpact } from '../../../src/infrastructure/repo/scripts/ci/impact.mjs';

test('a rename between product areas validates both its source and destination', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lilka-impact-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git('init');
    mkdirSync(join(cwd, 'src/server/api'), { recursive: true });
    mkdirSync(join(cwd, 'src/client/website'), { recursive: true });
    writeFileSync(join(cwd, 'src/server/api/shared.ts'), 'export const value = 1;\n');
    git('add', '.');
    git('-c', 'commit.gpgsign=false', '-c', 'user.name=CI fixture', '-c', 'user.email=ci@example.invalid', 'commit', '-m', 'fixture');
    const base = git('rev-parse', 'HEAD').trim();
    renameSync(join(cwd, 'src/server/api/shared.ts'), join(cwd, 'src/client/website/shared.ts'));
    git('add', '.');
    git('-c', 'commit.gpgsign=false', '-c', 'user.name=CI fixture', '-c', 'user.email=ci@example.invalid', 'commit', '-m', 'move fixture');
    const files = changedFiles(base, 'HEAD', cwd);
    expect(files).toContain('src/server/api/shared.ts');
    expect(files).toContain('src/client/website/shared.ts');
    expect(classifyImpact(files)).toMatchObject({ api: true, website: true });
    expect(changedFiles('missing-base', 'HEAD', cwd)).toBeNull();
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
