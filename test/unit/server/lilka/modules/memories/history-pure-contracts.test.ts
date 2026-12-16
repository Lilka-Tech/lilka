import 'reflect-metadata';
import { describe, expect, it, mock } from 'bun:test';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryDeletionWorkerService } from '@/server/lilka/memories/domain/services/history-deletion-worker.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { provenanceRecordRead } from '@/server/lilka/memories/domain/services/provenance-record-read';
import { assertProvenanceSourceSnapshot } from '@/server/lilka/memories/domain/services/provenance-source-snapshot';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { HistoryDeletionResponseSchema } from '@/server/lilka/memories/inbound/dtos/history-deletion.dto';
import { publicHistoryDeletion } from '@/server/lilka/memories/inbound/routers/history-deletion.router';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { verifyPositiveWrites } from '../../../../../shared/history-positive-write-verifier';

describe('history-write-preflight', () => {
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'owner' } };
  const gateway = () => new ScopedMemoryMcpGateway({} as any, {} as any, new MemoryMcpToolPolicyService(), {} as any);

  it('rejects unsafe native paths before creating a curatorial write intent', async () => {
    const service = gateway();
    for (const path of ['../private.md', 'root.md', '/private.md', 'facts/../private.md', 'facts\\private.md'])
      await expect(service.validateWrite({ ...input, name: 'memory_write_page', args: { path, body: 'Fact', expectedRevision: 0 } })).rejects.toThrow(
        'unsafe document path',
      );
    await service.validateWrite({ ...input, name: 'memory_write_page', args: { path: 'facts/evidence.md', body: 'Fact', expectedRevision: 0 } });
  });

  it('validates native revisions and read identifiers without dispatching data reads', async () => {
    const service = gateway();
    await expect(service.validateWrite({ ...input, name: 'memory_write_page', args: { path: 'memory.md', body: 'Fact' } })).rejects.toThrow('arguments');
    await expect(service.validateRead({ ...input, name: 'memory_query' })).rejects.toThrow('arguments');
    await expect(service.validateRead({ ...input, name: 'memory_read_page', args: { query: 'Fact' } })).rejects.toThrow('arguments');
    await service.validateRead({ ...input, name: 'memory_read_page', args: { path: 'memory.md' } });
    await service.validateRead({ ...input, name: 'memory_query', args: { query: 'Fact' } });
  });

  it('rejects caller-controlled scope arguments instead of silently widening the native target', async () => {
    const service = gateway();
    await expect(
      service.validateWrite({ ...input, name: 'memory_write_page', args: { path: 'memory.md', body: 'Fact', expectedRevision: 0, scope: 'foreign' } }),
    ).rejects.toThrow('arguments');
  });

  it('returns safe corrective guidance when a model routes a write through a curatorial read tool', async () => {
    const capabilities = Object.create(DotAgentsCapabilityService.prototype);
    capabilities.resolveMemoryTarget = async () => ({ privateEvidence: true, scope: { type: MemoryStoreScopeType.USER, id: 'owner' } });
    capabilities.curationSources = { recordProviderReadFailure: async () => {} };
    capabilities.memoryGateway = gateway();
    await expect(capabilities.readOperational({ scopeType: 'user', operation: 'memory_write_page' }, { taskId: 'task' })).rejects.toThrow(
      'a read tool cannot execute writes',
    );
    try {
      await capabilities.readOperational({ scopeType: 'user', operation: 'PRIVATE_SECRET_MARKER' }, { taskId: 'task' });
    } catch (error) {
      expect(String(error)).not.toContain('PRIVATE_SECRET_MARKER');
    }
  });
});

describe('history-positive-write-verifier', () => {
  const row = {
    id: 'new',
    backend: 'operational',
    status: 'completed',
    scopeType: 'user',
    scopeId: 'owner',
    taskId: 'task',
    batchId: 'batch',
    sourceIds: '["source"]',
  };
  const pair = () => [row, { ...row, id: 'new-2', backend: 'investigative' }];

  it('requires new completed writes in both providers with exact authority and provenance', () => {
    expect(verifyPositiveWrites(new Set(['old']), [{ ...row, id: 'old' }, ...pair()], 'owner', 'source')).toEqual(pair());
    expect(() => verifyPositiveWrites(new Set(['new', 'new-2']), pair(), 'owner', 'source')).toThrow();
    expect(() => verifyPositiveWrites(new Set(), [row], 'owner', 'source')).toThrow();
    for (const override of [
      { status: 'unknown' },
      { status: 'failed' },
      { scopeId: 'other' },
      { scopeType: 'project' },
      { batchId: null },
      { taskId: '' },
      { sourceIds: '["other"]' },
      { sourceIds: '["source","other"]' },
      { sourceIds: null },
    ]) {
      expect(() => verifyPositiveWrites(new Set(), [{ ...row, ...override }, pair()[1]!], 'owner', 'source')).toThrow();
    }
  });
});

describe('history-provenance-record-read', () => {
  for (const backend of ['operational', 'investigative']) {
    it(`requires unchanged ${backend} content before provenance reuse`, () => {
      const write = {
        backend,
        scopeType: 'user',
        scopeId: 'owner',
        status: 'completed',
        sourceIds: ['00000000-0000-4000-8000-000000000001'],
        operation: backend === 'operational' ? 'memory_write_page' : 'mempalace_add_drawer',
        request: backend === 'operational' ? { path: 'notes/fact.md', body: 'fact' } : { wing: 'notes', room: 'facts', content: 'fact' },
      } as any;
      const read = provenanceRecordRead(write);
      expect(read.read.name).toBe(backend === 'operational' ? 'memory_read_page' : 'mempalace_get_drawer');
      expect('mutation' in read).toBe(false);
      read.assertUnchanged({ body: 'fact' });
      for (const result of [{ body: 'changed' }, {}, { success: false }, { error: 'private error' }]) {
        expect(() => read.assertUnchanged(result)).toThrow('does not support');
      }
      expect(() => read.assertUnchanged({ body: 'fact' }, new Error('timeout'))).toThrow();
      expect(() => provenanceRecordRead({ ...write, status: 'unknown' })).toThrow();
      expect(() => provenanceRecordRead({ ...write, supersededByBatchId: 'new' })).toThrow();
    });
  }
});

describe('history-provenance-source-snapshot', () => {
  it('rejects deleted, changed, foreign or unlisted evidence and expired publication leases', async () => {
    const authority = {
      principalId: crypto.randomUUID(),
      batchId: crypto.randomUUID(),
      target: { type: 'project', id: crypto.randomUUID() },
      policyVersion: 1,
      leaseToken: crypto.randomUUID(),
    } as any;
    const batch = {
      authority,
      state: 'running',
      leaseToken: authority.leaseToken,
      leaseUntil: new Date(Date.now() + 60000),
      sources: [{ id: 'source', hash: 'hash' }],
    };
    let source: any = { id: 'source', principalId: authority.principalId, state: 'available', hash: 'hash', projectId: authority.target.id };
    const original = { ...source };
    const policy = { version: 1, chroniclesEnabled: true, policy: { enabled: true } };
    const user = { id: authority.principalId, activeAccountId: null as string | null };
    const manager = {
      getRepository: (entity: unknown) => ({
        findOne: async () => user,
        findOneBy: async (where: any) =>
          entity === CurationBatchEntity
            ? batch
            : entity === HistorySettingEntity
              ? policy
              : source && source.id === where.id && source.principalId === where.principalId
                ? source
                : null,
      }),
    } as any;
    await assertProvenanceSourceSnapshot(manager, authority, ['source']);
    user.activeAccountId = crypto.randomUUID();
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Account changed');
    user.activeAccountId = null;
    for (const change of [{ state: 'deleted' }, { state: 'expired' }, { hash: 'changed' }, { principalId: 'other' }, { projectId: 'other' }]) {
      source = { ...original, ...change };
      await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Evidence changed');
    }
    source = null;
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Evidence changed');
    source = original;
    policy.version = 2;
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Policy changed');
    policy.version = 1;
    (batch.sources[0] as any).kind = 'computer-history';
    authority.capturePolicyVersion = 1;
    policy.policy.enabled = false;
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Capture policy changed');
    policy.policy.enabled = true;
    authority.capturePolicyVersion = 2;
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Capture policy changed');
    authority.capturePolicyVersion = 1;
    (batch as any).purpose = 'chronicle';
    policy.chroniclesEnabled = false;
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Policy changed');
    policy.chroniclesEnabled = true;
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['unlisted'])).rejects.toThrow('Evidence changed');
    await expect(assertProvenanceSourceSnapshot(manager, authority, [])).rejects.toThrow('requires supporting');
    batch.leaseUntil = new Date(0);
    await expect(assertProvenanceSourceSnapshot(manager, authority, ['source'])).rejects.toThrow('Curation changed');
  });
});

describe('history-sql-cleanup-public-status', () => {
  it('exposes SQL progress without private hashes, page identifiers or claims of complete erasure', () => {
    const row = Object.assign(new HistoryDeletionEntity(), {
      id: crypto.randomUUID(),
      state: 'provider-pending',
      sourceIds: [],
      chronicleIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      errorCode: 'SQL_CLEANUP_PENDING',
      executionCleanup: null,
      providerOperations: [
        {
          writeId: crypto.randomUUID(),
          backend: MemoryBackendKind.OPERATIONAL,
          action: 'reassess',
          state: 'reassessed',
          residuals: 'present',
          sqlCleanup: {
            version: 1,
            state: 'unknown',
            beforeHash: 'a'.repeat(64),
            afterHash: 'b'.repeat(64),
            removedPageIds: ['c'.repeat(32)],
            reservedAt: new Date().toISOString(),
          },
        },
      ],
    });
    const result = HistoryDeletionResponseSchema.parse(publicHistoryDeletion(row));
    expect(result.providers[0].sqlCleanup).toMatchObject({ state: 'unknown', selectedVersions: 1, processedAt: null });
    expect(result.completeErasureVerified).toBe(false);
    expect(result.providers[0].residuals).toBe('present');
    expect(JSON.stringify(result)).not.toContain('beforeHash');
    expect(JSON.stringify(result)).not.toContain('afterHash');
    expect(JSON.stringify(result)).not.toContain('removedPageIds');
    const item = row.providerOperations[0];
    item.sqlCleanup!.state = 'processed';
    item.sqlCleanup!.processedAt = new Date().toISOString();
    expect(HistoryDeletionResponseSchema.parse(publicHistoryDeletion(row)).providers[0].sqlCleanup?.state).toBe('processed');
    expect(publicHistoryDeletion(row).completeErasureVerified).toBe(false);
  });
});

describe('history-deletion-worker', () => {
  it('resumes persisted deletions serially and does not overlap sweeps', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const steps: string[] = [];
    const deletions = {
      runnable: mock(async () => ['first', 'second']),
      removeLocalArtifacts: async (id: string) => {
        steps.push(`local:${id}`);
        if (id === 'first') await gate;
      },
      advanceExecutionCleanup: async (id: string) => {
        steps.push(`execution:${id}`);
      },
    };
    const providers = {
      removeRecords: async (id: string) => {
        steps.push(`remove:${id}`);
      },
      reconcileRecords: async (id: string) => {
        steps.push(`reconcile:${id}`);
      },
      cleanupOperationalSql: async (id: string) => {
        steps.push(`sql:${id}`);
      },
    };
    const worker = new HistoryDeletionWorkerService(deletions as any, providers as any);
    const running = worker.sweep();
    await Promise.resolve();
    await worker.sweep();
    expect(deletions.runnable).toHaveBeenCalledTimes(1);
    release();
    await running;
    expect(steps).toEqual([
      'local:first',
      'execution:first',
      'remove:first',
      'reconcile:first',
      'sql:first',
      'local:second',
      'execution:second',
      'remove:second',
      'reconcile:second',
      'sql:second',
    ]);
    await worker.onModuleDestroy();
    await worker.sweep();
    expect(deletions.runnable).toHaveBeenCalledTimes(1);
  });

  it('awaits in-flight cleanup on shutdown without starting further provider work', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const provider = mock(async () => {});
    const local = mock(async () => {
      await gate;
    });
    const worker = new HistoryDeletionWorkerService(
      { runnable: async () => ['first', 'second'], removeLocalArtifacts: local } as any,
      { removeRecords: provider, reconcileRecords: provider } as any,
    );
    const running = worker.sweep();
    await Promise.resolve();
    let stopped = false;
    const stopping = worker.onModuleDestroy().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    expect(stopped).toBe(false);
    release();
    await Promise.all([running, stopping]);
    expect(stopped).toBe(true);
    expect(local).toHaveBeenCalledTimes(1);
    expect(provider).not.toHaveBeenCalled();
  });

  it('continues other authorized deletions after SQL failure and retries on the next sweep', async () => {
    const sqlCalls: string[] = [];
    let failure = true;
    const worker = new HistoryDeletionWorkerService(
      { runnable: async () => ['first', 'second'], removeLocalArtifacts: async () => {}, advanceExecutionCleanup: async () => {} } as any,
      {
        removeRecords: async () => {},
        reconcileRecords: async () => {},
        cleanupOperationalSql: async (id: string) => {
          sqlCalls.push(id);
          if (id === 'first' && failure) throw new Error('synthetic unavailable native adapter');
        },
      } as any,
    );
    try {
      await worker.sweep();
      expect(sqlCalls).toEqual(['first', 'second']);
      failure = false;
      await worker.sweep();
      expect(sqlCalls).toEqual(['first', 'second', 'first', 'second']);
    } finally {
      await worker.onModuleDestroy();
    }
  });
});
