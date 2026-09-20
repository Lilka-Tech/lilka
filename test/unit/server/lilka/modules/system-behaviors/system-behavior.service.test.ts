import { describe, expect, it } from 'bun:test';
import {
  behaviorAgentId,
  behaviorSettingsRevision,
  migrateCompressionPrompt,
  promptRevision,
  resolveAgentlessConfig,
} from '@/server/lilka/system-behaviors/application/services/behavior-prompt';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';

describe('project behavior prompt migration', () => {
  it('keeps a single customized variant rather than selecting unchanged factory text', () => {
    expect(migrateCompressionPrompt({ conversation: CODEX_COMPACTION_PROMPT, preflight: 'custom' }).prompt).toBe('custom');
  });
  it('keeps factory when legacy variants are absent and honors the explicit new prompt', () => {
    expect(migrateCompressionPrompt({}).prompt).toBe(CODEX_COMPACTION_PROMPT);
    expect(migrateCompressionPrompt({ prompt: 'new', conversation: 'legacy' }).prompt).toBe('new');
  });
  it('derives a stable id for the legacy title agency by project and role', () => {
    expect(behaviorAgentId('a', 'title-agency')).toBe(behaviorAgentId('a', 'title-agency'));
    expect(behaviorAgentId('a', 'title-agency')).not.toBe(behaviorAgentId('b', 'title-agency'));
    expect(behaviorAgentId('a', 'title-agency')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(promptRevision('changed')).not.toBe(promptRevision('original'));
  });
});

describe('agent-less behavior configuration', () => {
  it('resolves compression defaults and honors overrides without any agent', () => {
    const defaults = resolveAgentlessConfig('context-compression', {});
    expect(defaults.systemPrompt).toBe(CODEX_COMPACTION_PROMPT);
    expect(defaults.taskPrompt.length).toBeGreaterThan(0);
    expect(defaults.modelId).toBeNull();

    const overridden = resolveAgentlessConfig('context-compression', { systemPrompt: 'custom', taskPrompt: 'task', modelId: 'm1' });
    expect(overridden.systemPrompt).toBe('custom');
    expect(overridden.taskPrompt).toBe('task');
    expect(overridden.modelId).toBe('m1');
  });
  it('resolves streaming-status defaults and treats blank model as no override', () => {
    const config = resolveAgentlessConfig('streaming-status', { modelId: '   ' });
    expect(config.systemPrompt.length).toBeGreaterThan(0);
    expect(config.modelId).toBeNull();
  });
  it('produces an order-independent settings revision that changes when prompts change', () => {
    const a = behaviorSettingsRevision({ systemPrompt: 'x', taskPrompt: 'y' });
    const b = behaviorSettingsRevision({ taskPrompt: 'y', systemPrompt: 'x' });
    expect(a).toBe(b);
    expect(behaviorSettingsRevision({ systemPrompt: 'z' })).not.toBe(a);
  });
});

describe('agency-backed behavior step + shared prompt editing', () => {
  function buildService(overrides: { steps?: any[]; agentPrompt?: string } = {}) {
    const stepRows: any[] = overrides.steps ?? [
      { id: 's1', name: 'Publish', description: 'do', maxRetries: 1, curationStage: 'chronicle', agentId: 'agent-1', parentId: null, stepKind: 'task' },
      { id: 'final', name: 'Finish', description: '', maxRetries: 0, curationStage: null, agentId: null, parentId: null, stepKind: 'final' },
    ];
    const created: any[] = [];
    const deleted: string[] = [];
    const updates: any[] = [];
    const agentUpdates: any[] = [];
    const projectRepo = { findOne: async () => ({ id: 'p1' }), findOneByOrFail: async () => ({ id: 'p1' }) };
    const settingsRepo = {
      findOne: async () => ({ enabled: true, prompts: {} }),
      manager: { getRepository: () => projectRepo },
    };
    const agentRow = { id: 'agent-1', systemPrompt: overrides.agentPrompt ?? 'shared prompt', model: null };
    const agentsRepo = {
      findOne: async () => agentRow,
      findOneBy: async () => agentRow,
      findOneByOrFail: async () => agentRow,
      update: async (id: string, data: any) => agentUpdates.push({ id, data }),
    };
    const agenciesRepo = { update: async (id: string, data: any) => updates.push({ agencyId: id, ...data }) };
    const stepsRepo = {
      findSequenceByAgency: async () => stepRows,
      findByAgency: async () => stepRows,
      create: async (data: any) => {
        const row = { id: `new-${created.length}`, ...data };
        created.push(row);
        stepRows.push(row);
        return row;
      },
      update: async (data: any) => {
        updates.push(data);
        return data;
      },
      delete: async (id: string) => {
        deleted.push(id);
      },
    };
    const binding = { resolve: async () => ({ agencyId: 'agency-1', agentId: 'agent-1', triggerId: 't1' }) };
    const service = new SystemBehaviorService(
      settingsRepo as never,
      undefined,
      agenciesRepo as never,
      agentsRepo as never,
      stepsRepo as never,
      binding as never,
      undefined,
    );
    return { service, created, deleted, updates, agentUpdates };
  }

  it('writes the shared prompt to the single behavior-owned agent with revision concurrency', async () => {
    const { service, agentUpdates } = buildService({ agentPrompt: 'old' });
    const expectedRevision = promptRevision('old');
    const result = await service.updateSharedPrompt({ behaviorKey: 'chronicle', projectId: 'p1', prompt: 'new shared', expectedRevision });
    expect(agentUpdates).toHaveLength(1);
    expect(agentUpdates[0].data.systemPrompt).toBe('new shared');
    expect(result.sharedPrompt).toBeDefined();
    // A stale revision is rejected.
    await expect(service.updateSharedPrompt({ behaviorKey: 'chronicle', projectId: 'p1', prompt: 'other', expectedRevision: 'stale' })).rejects.toThrow(
      'BEHAVIOR_PROMPT_REVISION_CONFLICT',
    );
  });

  it('rejects shared-prompt and step edits for agent-less behaviors', async () => {
    const { service } = buildService();
    await expect(service.updateSharedPrompt({ behaviorKey: 'context-compression', projectId: 'p1', prompt: 'x' })).rejects.toThrow(
      'BEHAVIOR_NOT_AGENCY_BACKED',
    );
    await expect(service.updateSteps({ behaviorKey: 'streaming-status', projectId: 'p1', steps: [{ name: 'a', description: 'b' }] })).rejects.toThrow(
      'BEHAVIOR_NOT_AGENCY_BACKED',
    );
  });

  it('replaces ordered steps, preserving curationStage by position and rewiring routes to the final step', async () => {
    const { service, created, updates } = buildService();
    await service.updateSteps({
      behaviorKey: 'chronicle',
      projectId: 'p1',
      steps: [
        { id: 's1', name: 'Publish (edited)', description: 'do it well', maxRetries: 2 },
        { name: 'Second stage', description: 'more work' },
      ],
    });
    // Existing step updated, one new step created, first curationStage preserved on position 0.
    expect(created).toHaveLength(1);
    expect(created[0].curationStage ?? null).toBeNull(); // position 1 had no prior stage
    const routeUpdate = updates.find((u) => u.id === 's1' && Array.isArray(u.allowedNextStepIds));
    expect(routeUpdate.allowedNextStepIds).toEqual([created[0].id]);
    const lastRoute = updates.find((u) => u.id === created[0].id && Array.isArray(u.allowedNextStepIds));
    expect(lastRoute.allowedNextStepIds).toEqual(['final']);
  });

  it('requires at least one step', async () => {
    const { service } = buildService();
    await expect(service.updateSteps({ behaviorKey: 'chronicle', projectId: 'p1', steps: [] })).rejects.toThrow('BEHAVIOR_REQUIRES_AT_LEAST_ONE_STEP');
  });
});
