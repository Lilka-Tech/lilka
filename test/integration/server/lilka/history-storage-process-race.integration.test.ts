import { expect, it } from 'bun:test';
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

for (const mixed of [false, true])
  it.skipIf(!process.env.LILKA_CHECKPOINT_NATIVE_BINARY)(
    `admits only one competing process and preserves retries at the shared quota (desktop status=${mixed})`,
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'lilka-quota-race-'));
      const children: ReturnType<typeof Bun.spawn>[] = [];
      try {
        await mkdir(join(directory, 'runtime/native'), { recursive: true });
        await copyFile(process.env.LILKA_CHECKPOINT_NATIVE_BINARY!, join(directory, 'runtime/native/harness-fs.node'));
        for (let round = 0; round < 4; round++) {
          const owner = crypto.randomUUID();
          const root = join(directory, 'computer-history', owner);
          await mkdir(root, { recursive: true, mode: 0o700 });
          const writers = [0, 1].map((index) => {
            const artifact = `${crypto.randomUUID()}.events.json`,
              ready = join(directory, `ready-${round}-${index}`);
            const child = Bun.spawn(
              [
                process.execPath,
                join(import.meta.dir, 'fixtures/history-quota-writer.ts'),
                directory,
                owner,
                artifact,
                ready,
                mixed && index === 1 ? 'status' : 'server',
              ],
              {
                env: { ...process.env, LILKA_DATA_DIR: directory },
                stdin: 'pipe',
                stdout: 'pipe',
                stderr: 'pipe',
              },
            );
            children.push(child);
            return { child, ready };
          });
          const deadline = Date.now() + 5000;
          while (
            !(
              await Promise.all(
                writers.map(({ ready }) =>
                  access(ready).then(
                    () => true,
                    () => false,
                  ),
                ),
              )
            ).every(Boolean)
          ) {
            if (Date.now() >= deadline || writers.some(({ child }) => child.exitCode !== null)) throw new Error('Writer did not reach barrier');
            await Bun.sleep(10);
          }
          for (const { child } of writers) {
            child.stdin.write('go');
            child.stdin.end();
          }
          const results = await Promise.all(
            writers.map(async ({ child }) => {
              const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
              return { code, error, output: output.trim() };
            }),
          );
          expect(results.map(({ code, error }) => ({ code, error }))).toEqual([
            { code: 0, error: '' },
            { code: 0, error: '' },
          ]);
          expect(results.map(({ output }) => output).sort()).toEqual(['capacity', 'written']);
          const names = await readdir(root);
          const artifacts = names.filter((name) => name.endsWith('.events.json'));
          const statuses = mixed ? await readdir(join(root, 'desktop-status-pending')) : [];
          expect(artifacts.length + statuses.length).toBe(1);
          expect(names.length).toBe(1 + artifacts.length + (mixed ? 1 : 0));
          const paths = [
            ...artifacts.map((name) => join(root, name)),
            ...statuses.map((name) => join(root, 'desktop-status-pending', name)),
            join(root, '.history-quota.lock'),
          ];
          const bytes = (await Promise.all(paths.map((path) => stat(path)))).reduce((sum, item) => sum + item.size, 0);
          expect(bytes).toBeLessThanOrEqual(512);
          expect(bytes).toBeGreaterThan(0);
          if (artifacts.length) expect(JSON.parse(await readFile(join(root, artifacts[0]!), 'utf8'))).toBe('x'.repeat(510));
          else expect(JSON.parse(await readFile(join(root, 'desktop-status-pending', statuses[0]!), 'utf8')).event.state).toBe('permission-required');
        }
      } finally {
        for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
        await Promise.all(children.map((child) => child.exited));
        await rm(directory, { recursive: true, force: true });
      }
    },
    20000,
  );
