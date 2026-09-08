import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-enforcement-'));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});
function fixture(code: string) {
  const traces: any[] = [];
  const entity = {
    id: 'tool-script',
    kind: 'custom',
    status: 'ready',
    projectId: 'project-a',
    ref: 'script',
    runtimeName: 'script_local',
    version: '1.0.0',
    digest: 'sha256:test',
    name: 'Script',
    description: 'Owned test',
    executor: { type: 'script', runtime: 'python', entrypoint: 'main.py', files: { 'main.py': code } },
    parametersSchema: { type: 'object' },
    outputSchema: null,
    compatibility: { enforcement: { darwin: 'enforced', linux: 'enforced' } },
    permissionManifest: {
      network: { hosts: [], protocols: [], methods: [], allowRedirects: false, allowPrivate: false },
      filesystem: 'none',
      subprocess: false,
      secrets: [],
      limits: { timeoutMs: 1500, memoryMiB: 256, maxInputBytes: 1024, maxOutputBytes: 4096, maxConcurrency: 1 },
    },
  };
  const entities: any[] = [entity];
  const service = new CustomToolRuntimeService(
    { findOneBy: async () => ({ localFolderPath: root }) } as never,
    { findOne: async ({ where }: any) => entities.find((item) => (where.ref ? item.ref === where.ref : item.id === where.id)) } as never,
    { find: async () => [] } as never,
    {} as never,
    {} as never,
    {} as never,
    new WorkspaceCommandSafetyService(),
    {
      create: (x: any) => x,
      save: async (x: any) => {
        traces.push(x);
        return x;
      },
      findOne: async () => traces.at(-1),
    } as never,
  );
  return { service, entity, traces, entities };
}
test('records observed degraded script execution despite a false enforced declaration', async () => {
  const { service, traces } = fixture('import json\nprint(json.dumps({"ok":True}))');
  const result = await service.executeByRefDetailed('project-a', 'script', {});
  expect(result.output).toEqual({ ok: true });
  expect(result.trace.enforcement).toBe('degraded');
  expect(traces[0].status).toBe('succeeded');
});
test('keeps failed and cancelled script traces degraded', async () => {
  const failed = fixture('raise RuntimeError("controlled-script-failure")');
  await expect(failed.service.executeByRefDetailed('project-a', 'script', {})).rejects.toThrow();
  expect(failed.traces[0]).toMatchObject({ enforcement: 'degraded', status: 'failed' });
  const cancelled = fixture('import time\ntime.sleep(10)');
  const abort = new AbortController();
  const running = cancelled.service.executeByRefDetailed('project-a', 'script', {}, abort.signal);
  setTimeout(() => abort.abort(), 100);
  await expect(running).rejects.toThrow('cancelled');
  expect(cancelled.traces[0]).toMatchObject({ enforcement: 'degraded', status: 'cancelled' });
});

test('does not start a script when cancellation was already requested', async () => {
  const marker = join(root, 'preabort-marker');
  const { service, traces } = fixture(`open(${JSON.stringify(marker)}, "w").write("ran")\nprint("{}")`);
  const abort = new AbortController();
  abort.abort();
  await expect(service.executeByRefDetailed('project-a', 'script', {}, abort.signal)).rejects.toThrow('cancelled');
  expect(existsSync(marker)).toBe(false);
  expect(traces[0]).toMatchObject({ enforcement: 'degraded', status: 'cancelled' });
});

test('propagates observed degradation through nested compositions on success and failure', async () => {
  for (const fail of [false, true]) {
    const fixtureCase = fixture(fail ? 'raise RuntimeError("controlled failure")' : 'print("{}")');
    const { service, entity, traces, entities } = fixtureCase;
    for (const [ref, target] of [
      ['inner', 'script'],
      ['outer', 'inner'],
    ])
      entities.push({
        ...entity,
        id: ref,
        ref,
        runtimeName: ref,
        executor: { type: 'composition', nodes: [{ id: 'node', toolRef: target, dependsOn: [], retries: 0 }] },
      });
    if (fail) await expect(service.executeByRefDetailed('project-a', 'outer', {})).rejects.toThrow();
    else await service.executeByRefDetailed('project-a', 'outer', {});
    expect(traces).toHaveLength(3);
    for (const trace of traces) expect(trace).toMatchObject({ enforcement: 'degraded', status: fail ? 'failed' : 'succeeded' });
  }
});
