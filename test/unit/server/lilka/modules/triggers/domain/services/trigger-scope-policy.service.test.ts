import { describe, expect, it } from 'bun:test';
import { TriggerScopePolicyService } from '@/server/lilka/triggers/domain/services/trigger-scope-policy.service';

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function repo(rows: Array<Record<string, unknown>>) {
  return {
    findOne: async ({ where }: { where: { id: string } }) => rows.find((row) => row.id === where.id) ?? null,
  };
}

describe('TriggerScopePolicyService', () => {
  it('accepts only owned and linked targets', async () => {
    const policy = new TriggerScopePolicyService(
      repo([{ id: PROJECT_ID, linkedAgencyIds: ['agency-1'], linkedAgentIds: ['agent-1'] }]) as never,
      repo([{ id: 'agency-1', projectId: PROJECT_ID }]) as never,
      repo([{ id: 'agent-1', scopeProjectId: PROJECT_ID }]) as never,
      repo([{ id: 'conversation-1', projectId: PROJECT_ID }]) as never,
    );

    await expect(policy.assertTargets(PROJECT_ID, { agencyId: 'agency-1', agentId: 'agent-1', conversationId: 'conversation-1' })).resolves.toBeUndefined();
  });

  it('rejects a valid target id owned by another project', async () => {
    const policy = new TriggerScopePolicyService(
      repo([{ id: PROJECT_ID, linkedAgencyIds: ['agency-1'], linkedAgentIds: [] }]) as never,
      repo([{ id: 'agency-1', projectId: '22222222-2222-4222-8222-222222222222' }]) as never,
      repo([]) as never,
      repo([]) as never,
    );

    await expect(policy.assertTargets(PROJECT_ID, { agencyId: 'agency-1' })).rejects.toThrow('TRIGGER_TARGET_OUT_OF_SCOPE');
  });

  it('rejects an owned but unavailable target', async () => {
    const policy = new TriggerScopePolicyService(
      repo([{ id: PROJECT_ID, linkedAgencyIds: [], linkedAgentIds: [] }]) as never,
      repo([{ id: 'agency-1', projectId: PROJECT_ID }]) as never,
      repo([]) as never,
      repo([]) as never,
    );

    await expect(policy.assertTargets(PROJECT_ID, { agencyId: 'agency-1' })).rejects.toThrow('TRIGGER_TARGET_OUT_OF_SCOPE');
  });
});
