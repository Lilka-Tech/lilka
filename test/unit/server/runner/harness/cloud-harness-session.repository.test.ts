import { describe, expect, it } from 'bun:test';
import { TypeOrmCloudHarnessSessionRepository } from '@/server/apps/coding-agents/runner/harness/outbound/typeorm-cloud-harness-session.repository';

describe('TypeOrmCloudHarnessSessionRepository', () => {
  it('bootstraps a running harness session keyed by runId', async () => {
    const saved: Array<Record<string, unknown>> = [];
    const repository = {
      findOneBy: async ({ runId }: { runId: string }) => saved.find((row) => row.runId === runId) ?? null,
      create: (value: Record<string, unknown>) => value,
      save: async (value: Record<string, unknown>) => {
        const next = { id: 'session-1', ...value };
        const index = saved.findIndex((row) => row.runId === value.runId);
        if (index >= 0) saved[index] = next;
        else saved.push(next);
        return next;
      },
    };
    const sessions = new TypeOrmCloudHarnessSessionRepository(repository as never);
    const first = await sessions.bootstrap({
      runId: 'run-1',
      taskId: 'task-1',
      projectId: 'project-1',
      bundleDigest: 'sha256:abc',
      workspaceRef: '/tmp/lilka-cloud-harness-1',
    });
    expect(first).toMatchObject({
      id: 'session-1',
      runId: 'run-1',
      taskId: 'task-1',
      projectId: 'project-1',
      bundleDigest: 'sha256:abc',
      workspaceRef: '/tmp/lilka-cloud-harness-1',
      status: 'running',
    });

    const resumed = await sessions.bootstrap({
      runId: 'run-1',
      taskId: 'task-1',
      projectId: 'project-1',
      bundleDigest: 'sha256:def',
      workspaceRef: '/tmp/lilka-cloud-harness-2',
    });
    expect(resumed).toMatchObject({
      id: 'session-1',
      bundleDigest: 'sha256:def',
      workspaceRef: '/tmp/lilka-cloud-harness-2',
      status: 'running',
    });
    expect(saved).toHaveLength(1);
  });
});
