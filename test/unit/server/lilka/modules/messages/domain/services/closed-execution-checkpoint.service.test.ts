import { describe, expect, it } from 'bun:test';
import { ClosedExecutionCheckpointService } from '@/server/lilka/messages/domain/services/closed-execution-checkpoint.service';

const RUN_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d953';
const OWNER_ID = '019b96d2-8488-7c5f-9a91-7e39bb11d954';

function repository() {
  const row: Record<string, unknown> = { id: RUN_ID, status: 'running' };
  return {
    row,
    findById: async () => ({ ...row }),
    update: async (_id: string, data: Record<string, unknown>) => Object.assign(row, data),
    claimClosedCheckpoint: async (_id: string, version: number, checkpoint: Record<string, unknown>) => {
      if (row.status !== 'waiting_input' || row.checkpointVersion !== version) return false;
      Object.assign(row, { status: 'running', checkpointVersion: version + 1, waitingRequestId: null, closedCheckpoint: checkpoint });
      return true;
    },
  };
}

function checkpointInput() {
  return {
    runId: RUN_ID as any,
    ownerId: OWNER_ID as any,
    requestId: 'request-1',
    schema: {
      type: 'object',
      properties: { folder: { type: 'string', minLength: 1 } },
      required: ['folder'],
      additionalProperties: false,
    },
    pendingProposalId: 'proposal-1',
    observationReferences: ['observation-1'],
    completedEffectFingerprints: ['effect-1'],
  };
}

describe('ClosedExecutionCheckpointService', () => {
  it('persists enough state to reconstruct the checkpoint after restart', async () => {
    const repo = repository();
    const service = new ClosedExecutionCheckpointService(repo as any);
    const suspended = await service.suspend(checkpointInput());
    const restarted = new ClosedExecutionCheckpointService(repo as any);
    expect(await restarted.find(RUN_ID as any, OWNER_ID as any)).toEqual(suspended);
    expect(repo.row).toMatchObject({ status: 'waiting_input', checkpointVersion: 1, waitingRequestId: 'request-1' });
  });

  it('rejects stale versions, wrong owners, surplus fields and schema-invalid values before resume', async () => {
    const repo = repository();
    const service = new ClosedExecutionCheckpointService(repo as any);
    await service.suspend(checkpointInput());
    await expect(service.resume({ runId: RUN_ID as any, ownerId: OWNER_ID as any, expectedVersion: 0, values: { folder: 'src' } })).rejects.toThrow('version');
    await expect(service.resume({ runId: RUN_ID as any, ownerId: crypto.randomUUID() as any, expectedVersion: 1, values: { folder: 'src' } })).rejects.toThrow(
      'owner',
    );
    await expect(
      service.resume({ runId: RUN_ID as any, ownerId: OWNER_ID as any, expectedVersion: 1, values: { folder: 'src', extra: true } }),
    ).rejects.toThrow('schema');
    await expect(service.resume({ runId: RUN_ID as any, ownerId: OWNER_ID as any, expectedVersion: 1, values: { folder: '' } })).rejects.toThrow('schema');
    expect(repo.row.status).toBe('waiting_input');
  });

  it('resumes atomically and preserves completed effect fingerprints', async () => {
    const repo = repository();
    const service = new ClosedExecutionCheckpointService(repo as any);
    await service.suspend(checkpointInput());
    const resumed = await service.resume({ runId: RUN_ID as any, ownerId: OWNER_ID as any, expectedVersion: 1, values: { folder: 'src' } });
    expect(resumed).toMatchObject({ version: 2, values: { folder: 'src' }, completedEffectFingerprints: ['effect-1'] });
    expect(repo.row).toMatchObject({ status: 'running', checkpointVersion: 2, waitingRequestId: null });
  });

  it('validates a persisted response without exposing its owner id or marking the run resumed before an executor exists', async () => {
    const repo = repository();
    const service = new ClosedExecutionCheckpointService(repo as any);
    await service.suspend(checkpointInput());
    const resumed = await service.resumeForRun({ runId: RUN_ID as any, expectedVersion: 1, values: { folder: 'src' } });
    expect(resumed.values).toEqual({ folder: 'src' });
    expect(resumed.version).toBe(2);
    expect(repo.row).toMatchObject({ status: 'waiting_input', checkpointVersion: 1, waitingRequestId: 'request-1' });
  });
});
