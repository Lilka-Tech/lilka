import { expect, it } from 'bun:test';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await delay(10);
  }
  throw new Error('Projection did not settle');
}
function fixture(execute: (id: string) => Promise<unknown> = async (id) => ({ id })) {
  const projects = ['a', 'b'].map((id) => ({ id, localFolderPath: `/qa/${id}`, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' }));
  const written: unknown[] = [];
  const warnings: string[] = [];
  const dataSource = { subscribers: [] as any[] };
  const service = new HarnessProjectionRefreshService(
    { findAll: async () => projects, findById: async (id: string) => projects.find((project) => project.id === id) } as never,
    { execute } as never,
    { isConfigured: async () => true, readManifest: async () => ({ project: { originId: 'shared-origin' } }) } as never,
    { resolveForProject: (project: { id: string }) => ({ harnessRoot: `/qa/${project.id}/.lilka` }) } as never,
    {
      migrateV4: async (_: string, snapshot: unknown) => {
        written.push(snapshot);
      },
    } as never,
    dataSource as never,
    { warn: (message: string) => warnings.push(message) } as never,
  );
  return { service, dataSource, written, warnings };
}

it('coalesces a mutation burst and reruns after a mutation during refresh without losing the latest state', async () => {
  let version = 0;
  let release: (() => void) | undefined;
  const f = fixture(async (id) => {
    const observed = version;
    if (id === 'a' && observed === 1)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return { id, version: observed };
  });
  try {
    f.service.onApplicationBootstrap();
    await until(() => f.written.length === 2);
    f.written.length = 0;
    version = 1;
    for (let i = 0; i < 20; i++) f.service.invalidate('a');
    await until(() => Boolean(release));
    version = 2;
    f.service.invalidate('a');
    release!();
    await until(() => f.written.some((value: any) => value.id === 'a' && value.version === 2));
    expect(f.written.filter((value: any) => value.id === 'a')).toEqual([
      { id: 'a', version: 1 },
      { id: 'a', version: 2 },
    ]);
  } finally {
    release?.();
    f.service.onApplicationShutdown();
  }
});

it('isolates a failed project and continues refreshing the other configured project', async () => {
  const f = fixture(async (id) => {
    if (id === 'a') throw new Error('QA unavailable');
    return { id };
  });
  try {
    await f.service.refresh();
    expect(f.written).toEqual([{ id: 'b' }]);
    expect(f.warnings).toEqual([expect.stringContaining('projectId="a"')]);
  } finally {
    f.service.onApplicationShutdown();
  }
});

it('does not schedule or perform another projection after shutdown during an in-flight refresh', async () => {
  let release: (() => void) | undefined;
  let calls = 0;
  const f = fixture(async (id) => {
    calls++;
    if (calls === 1)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return { id };
  });
  const running = f.service.refresh(new Set(['a']));
  await until(() => Boolean(release));
  f.service.invalidate('a');
  f.service.onApplicationShutdown();
  release!();
  await running;
  await delay(450);
  f.service.onApplicationShutdown();
  expect(calls).toBe(1);
  expect(f.dataSource.subscribers).toHaveLength(0);
});
