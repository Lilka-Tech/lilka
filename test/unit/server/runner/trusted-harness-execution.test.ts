import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { CloudHarnessExecutionService } from '@/server/apps/coding-agents/runner/harness/application/cloud-harness-execution.service';
import { TypeOrmRunnerJobRepository } from '@/server/apps/coding-agents/runner/outbound/typeorm-runner-job.repository';

const envNames = ['RUNNER_TRUSTED_TENANT_IDS', 'RUNNER_TRUSTED_ARTIFACT_DIGESTS', 'CLOUD_MULTI_TENANT_EXECUTION_ENABLED'] as const;
let previous: Record<string, string | undefined>;
beforeEach(() => {
  previous = Object.fromEntries(envNames.map((key) => [key, process.env[key]]));
  for (const name of envNames) delete process.env[name];
});
afterEach(() => {
  for (const name of envNames) {
    const value = previous[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});
it('rejects untrusted jobs and multi-tenant mode at the actual execution entrypoint before reading context or secrets', async () => {
  const load = mock(async () => {
    throw new Error('CONTEXT_REACHED');
  });
  const execution = Object.assign(Object.create(CloudHarnessExecutionService.prototype), { contextLoader: { load } }) as CloudHarnessExecutionService;
  const job = { tenantId: 'tenant-a', artifactDigest: 'sha256:a' } as any;
  await expect(execution.execute(job, new AbortController().signal)).rejects.toThrow('not allowlisted');
  expect(load).not.toHaveBeenCalled();
  process.env.RUNNER_TRUSTED_TENANT_IDS = 'tenant-b';
  process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = 'sha256:a';
  await expect(execution.execute(job, new AbortController().signal)).rejects.toThrow('not allowlisted');
  expect(load).not.toHaveBeenCalled();
  process.env.RUNNER_TRUSTED_TENANT_IDS = 'tenant-a';
  process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'true';
  await expect(execution.execute(job, new AbortController().signal)).rejects.toThrow('not a multi-tenant isolation boundary');
  expect(load).not.toHaveBeenCalled();
  process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED = 'false';
  await expect(execution.execute(job, new AbortController().signal)).rejects.toThrow('CONTEXT_REACHED');
  expect(load).toHaveBeenCalledTimes(1);
});
it('never queries or recovers another scope when trust configuration is absent', async () => {
  const query = mock(async () => []),
    transaction = mock(async () => {});
  const repository = new TypeOrmRunnerJobRepository({ query, transaction } as any, {} as any, {} as any);
  expect(await repository.claimNext('runner', 1000)).toBeNull();
  expect(await repository.recoverStale()).toBe(0);
  expect(query).not.toHaveBeenCalled();
  expect(transaction).not.toHaveBeenCalled();
});
it('restricts claim and schema rejection queries to explicit tenant/artifact identities', async () => {
  process.env.RUNNER_TRUSTED_TENANT_IDS = 'tenant-a';
  process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS = 'sha256:a';
  const calls: any[] = [];
  const repository = new TypeOrmRunnerJobRepository(
    {
      transaction: async (fn: any) =>
        fn({
          query: async (sql: string, params: any) => {
            calls.push({ sql, params });
            return [];
          },
        }),
    } as any,
    {} as any,
    {} as any,
  );
  expect(await repository.claimNext('runner', 1000)).toBeNull();
  expect(calls).toHaveLength(2);
  for (const call of calls) {
    expect(call.sql).toContain('ANY($2::text[])');
    expect(call.sql).toContain('ANY($3::text[])');
    expect(call.params.slice(1)).toEqual([['tenant-a'], ['sha256:a']]);
  }
});
