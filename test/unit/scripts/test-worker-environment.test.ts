import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { batchEnvironment } from '../../scripts/lib/test-worker-pool.mjs';

const databaseUrl = 'postgres://local-fixture';
const nonPostgresTiers = ['pure', 'sqlite', 'native-history', 'e2e', 'unknown'];

describe('test worker database environment', () => {
  it('removes the PostgreSQL connection only from non-PostgreSQL child environments', () => {
    const parent = { DATABASE_URL: databaseUrl, PATH: '/fixture/bin', LILKA_PRESERVED_ENV: 'preserved' };
    for (const tier of [...nonPostgresTiers, undefined]) {
      expect(batchEnvironment({ tier }, parent)).toEqual({ PATH: '/fixture/bin', LILKA_PRESERVED_ENV: 'preserved' });
      expect(parent.DATABASE_URL).toBe(databaseUrl);
    }
  });

  it('copies the PostgreSQL environment, preserving the parent object and absent values', () => {
    const parent = { DATABASE_URL: databaseUrl, LILKA_PRESERVED_ENV: 'preserved' };
    const child = batchEnvironment({ tier: 'postgres' }, parent);
    expect(child).toEqual(parent);
    expect(child).not.toBe(parent);
    delete child.DATABASE_URL;
    expect(parent.DATABASE_URL).toBe(databaseUrl);
    expect(batchEnvironment({ tier: 'postgres' }, {})).toEqual({});
  });

  it('applies isolation through the real pool and bounded worker while PostgreSQL inherits its connection', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-test-worker-env-'));
    try {
      const batches = await Promise.all(
        [...nonPostgresTiers, 'postgres'].map(async (tier) => {
          const path = join(directory, `${tier}.test.ts`);
          await writeFile(
            path,
            `import { expect, test } from 'bun:test';
test('child environment', () => {
  expect(process.env.DATABASE_URL).toBe(${tier === 'postgres' ? JSON.stringify(databaseUrl) : 'undefined'});
  expect(process.env.LILKA_PRESERVED_ENV).toBe('preserved');
});`,
          );
          return { id: `environment:${tier}`, tier, paths: [path], files: [path], concurrency: 1 };
        }),
      );
      const workerModule = pathToFileURL(resolve('test/scripts/lib/test-worker-pool.mjs')).href;
      const child = Bun.spawn(
        [
          process.execPath,
          '-e',
          `import { runBatchPool } from ${JSON.stringify(workerModule)};
const result = await runBatchPool(${JSON.stringify(batches)});
console.log(JSON.stringify({ ...result, parentDatabasePreserved: process.env.DATABASE_URL === ${JSON.stringify(databaseUrl)} }));`,
        ],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            DATABASE_URL: databaseUrl,
            LILKA_PRESERVED_ENV: 'preserved',
            LILKA_TEST_CACHE_DIR: join(directory, 'cache'),
            LILKA_TEST_MAX_WORKERS: '2',
            CI: 'true',
          },
          stdout: 'pipe',
          stderr: 'pipe',
        },
      );
      const [output, errors, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(errors).toBe('');
      expect(exitCode).toBe(0);
      expect(JSON.parse(output)).toEqual({ passed: 6, failed: false, parentDatabasePreserved: true });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);
});
