import 'reflect-metadata';
import { describe, expect, it, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { MEMORY_MANAGER_PROMPT_VERSION, OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { sameCurationAuthority } from '@/server/lilka/memories/domain/history.types';
import { curationCompletionState } from '@/server/lilka/memories/domain/services/curation-completion';
import { curationCoverageInstructions } from '@/server/lilka/memories/domain/services/curation-coverage-instructions';
import { curationPromptVersion } from '@/server/lilka/memories/domain/services/curation-prompt-version';
import { CurationSourceAccessService } from '@/server/lilka/memories/domain/services/curation-source-access.service';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryCurationAuditService } from '@/server/lilka/memories/domain/services/memory-curation-audit.service';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import {
  MEMORY_EXTRACT_STEP_DESCRIPTION,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  MEMORY_REVIEW_STEP_DESCRIPTION,
} from '@/server/shared/constants/system-agency.constants';

describe('curation-agency-readiness', () => {
  it('requires reviewed stage configuration without rewriting legacy agencies', async () => {
    const service = Object.create(HistoryCurationService.prototype);
    service.history = { setting: async () => ({ chroniclesEnabled: false, policy: { enabled: false }, rules: [] }) } as any;
    const step: any = {
      id: '00000000-0000-4000-8000-000000000001',
      agencyId: '00000000-0000-4000-8000-000000000002',
      name: 'Custom step',
      stepKind: 'normal',
      agent: {
        id: '00000000-0000-4000-8000-000000000090',
        systemPrompt: 'Captured',
        model: {
          id: '00000000-0000-4000-8000-000000000091',
          provider: { id: '00000000-0000-4000-8000-000000000092' },
          name: 'Configured',
          interactionKind: 'generative',
          supportsStreaming: true,
          supportsTools: true,
          inputModalities: ['text'],
        },
      },
    };
    service.db = {
      getRepository: () => ({
        find: async () => [
          step,
          { id: '00000000-0000-4000-8000-000000000080', stepKind: 'final' },
          { id: '00000000-0000-4000-8000-000000000081', stepKind: 'fail' },
        ],
        findOneBy: async () => ({ id: step.agencyId, entryStepId: step.id }),
      }),
    };
    const configured = (images: boolean) =>
      service.validateAgency('memory', images, step.agencyId, null, { type: 'user', id: '00000000-0000-4000-8000-000000000099' });
    service.modules = { get: () => ({ resolveInstalled: () => ({ embeddingAssetsPresent: true }) }) };
    await expect(configured(false)).rejects.toThrow('explicit curation stage');
    expect(step.curationStage).toBeUndefined();
    step.curationStage = 'operational';
    expect(await configured(false)).toMatchObject([
      { stepId: step.id, agencyId: step.agencyId, stage: 'operational', systemPrompt: 'Captured', modelId: step.agent.model.id, entryStepId: step.id },
    ]);
    await expect(configured(true)).rejects.toThrow('image-capable');
    step.curationStage = 'summary';
    await configured(true);
    await expect(configured(false)).resolves.toBeDefined();
  });

  it('accepts the explicit canonical USER template and blocks customized project prompts', async () => {
    const service = Object.create(HistoryCurationService.prototype);
    service.history = { setting: async () => ({ chroniclesEnabled: false, policy: { enabled: false }, rules: [] }) } as any;
    const agencyId = '00000000-0000-4000-8000-000000000101';
    const stages = ['classify', 'operational', 'summary'];
    const descriptions = [MEMORY_REVIEW_STEP_DESCRIPTION, MEMORY_EXTRACT_STEP_DESCRIPTION, MEMORY_NOTIFICATION_STEP_DESCRIPTION];
    const steps = stages.map((stage, i) => ({
      id: randomUUID(),
      agencyId,
      stepKind: 'normal',
      name: stage,
      curationStage: stage,
      description: descriptions[i],
      agent: {
        id: randomUUID(),
        systemPrompt: OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT,
        model: {
          id: randomUUID(),
          name: 'Configured',
          supportsTools: true,
          supportsStreaming: true,
          interactionKind: 'generative',
          provider: { id: randomUUID() },
        },
      },
    }));
    const projectId = randomUUID();
    service.db = {
      getRepository: (entity: unknown) =>
        entity === AgencyEntity
          ? { findOneBy: async () => ({ id: agencyId, projectId, entryStepId: steps[0].id }) }
          : { find: async () => [...steps, { id: randomUUID(), stepKind: 'final' }, { id: randomUUID(), stepKind: 'fail' }] },
    };
    const execute = () => service.validateAgency('memory', false, agencyId, null, { type: 'user', id: randomUUID() });
    expect(await execute()).toHaveLength(3);
    steps[1].description = 'Custom shared-project instructions';
    await expect(execute()).rejects.toThrow('canonical reviewed prompts');
    steps[1].description = descriptions[1];
    steps[1].agent.systemPrompt = 'Custom project instructions';
    await expect(execute()).rejects.toThrow('canonical reviewed prompts');
  });
});

describe('curation-authority-equality', () => {
  test('authority equality ignores key order but rejects extra fields and changed ownership/binding', () => {
    const principalId = randomUUID(),
      batchId = randomUUID(),
      deletionId = randomUUID(),
      writeId = randomUUID(),
      leaseToken = randomUUID();
    const left = { principalId, target: { type: 'user', id: principalId }, batchId, policyVersion: 1, leaseToken, reassessment: { deletionId, writeId } };
    const right = { reassessment: { writeId, deletionId }, leaseToken, policyVersion: 1, batchId, target: { id: principalId, type: 'user' }, principalId };
    expect(sameCurationAuthority(left, right)).toBe(true);
    expect(sameCurationAuthority(left, { ...right, extra: 'ignored?' })).toBe(false);
    expect(sameCurationAuthority(left, { ...right, target: { ...right.target, projectId: randomUUID() } })).toBe(false);
    expect(sameCurationAuthority(left, { ...right, principalId: randomUUID() })).toBe(false);
    expect(sameCurationAuthority(left, { ...right, reassessment: { ...right.reassessment, writeId: randomUUID() } })).toBe(false);
    expect(sameCurationAuthority(left, { ...right, leaseToken: randomUUID() })).toBe(false);
    expect(sameCurationAuthority(null, null)).toBe(false);
  });
});

describe('curation-coverage-instructions', () => {
  it('does not describe structured sources as missing accessibility capture', () => {
    for (const kind of ['conversation', 'execution', 'chronicle'] as const) {
      const instructions = curationCoverageInstructions([{ kind }]);
      expect(instructions).toContain('structured sources, not screen captures');
      expect(instructions).not.toContain('accessibilityAvailable=false');
      expect(instructions).toContain('not evidence of a capture failure or proof of completeness');
    }
  });

  it('limits capture flags to history evidence in mixed batches', () => {
    const instructions = curationCoverageInstructions([{ kind: 'computer-history' }, { kind: 'conversation' }]);
    expect(instructions).toContain('For computer-history sources only');
    expect(instructions).toContain('accessibilityAvailable=false');
    expect(instructions).toContain('accessibilityTextLimitReached=true');
    expect(instructions).toContain('Missing coverage flags on legacy computer-history evidence do not prove completeness');
    expect(instructions).toContain('Do not invent accessibility or screenshot availability flags');
  });
});

describe('curation-task-tool-policy', () => {
  test('resolves stage permissions from the persisted step and rejects foreign ownership', async () => {
    const binding = { stepId: 'step', agencyId: 'agency', stage: 'classify' };
    const task: any = { status: 'running', agencyId: 'agency', stepId: 'step', triggerExecution: { curation: { stageBindings: [binding] } } };
    let step: any = { agencyId: 'agency', curationStage: 'classify' };
    const policy = new CurationTaskToolPolicyService(
      { getRepository: (entity: unknown) => ({ findOneBy: async () => (entity === StepEntity ? step : task) }) } as any,
      { authorize: async () => ({ batch: { purpose: 'memory' } }) } as any,
      {} as any,
    );
    expect((await policy.allowedTools('task'))!.has('write_operational_memory')).toBe(false);
    await expect(policy.assertDispatch('task', 'write_operational_memory', 'step')).rejects.toThrow('not authorized');
    await policy.assertDispatch('task', 'read_curation_sources', 'step');
    await expect(policy.assertDispatch('task', 'read_curation_sources', 'stale-step')).rejects.toThrow('step changed');
    step.curationStage = 'operational';
    await expect(policy.allowedTools('task')).rejects.toThrow('changed after execution approval');
    // Simulate a separately approved execution, not an edit to the old authority.
    binding.stage = 'operational';
    expect((await policy.allowedTools('task'))!.has('write_operational_memory')).toBe(true);
    await policy.assertDispatch('task', 'write_operational_memory', 'step');
    step.curationStage = 'summary';
    binding.stage = 'summary';
    await expect(policy.assertDispatch('task', 'write_operational_memory', 'step')).rejects.toThrow('not authorized');
    step.curationStage = 'chronicle';
    binding.stage = 'chronicle';
    await expect(policy.allowedTools('task')).rejects.toThrow('purpose');
    step = { agencyId: 'foreign', curationStage: 'operational' };
    await expect(policy.allowedTools('task')).rejects.toThrow('ownership');
    step = null;
    await expect(policy.allowedTools('task')).rejects.toThrow('ownership');
  });

  test('uses persisted task type and authorizes each curation capability set', async () => {
    let task: any = null;
    let purpose = 'memory';
    let calls = 0;
    let revoked = false;
    const authorize = async () => {
      calls++;
      if (revoked) throw new Error('revoked');
      return { batch: { purpose } };
    };
    const policy = new CurationTaskToolPolicyService(
      { getRepository: () => ({ findOneBy: async () => task }) } as any,
      { authorize } as any,
      { authorizeTask: authorize } as any,
    );
    expect(await policy.allowedTools()).toBeNull();
    await expect(policy.allowedTools('missing')).rejects.toThrow('not found');
    task = { status: 'running', triggerExecution: null };
    expect(await policy.allowedTools('ordinary')).toBeNull();
    expect(calls).toBe(0);
    task.triggerExecution = { curation: {} };
    await expect(policy.allowedTools('task')).rejects.toThrow('approved stage snapshot');
    purpose = 'chronicle';
    await expect(policy.allowedTools('task')).rejects.toThrow('approved stage snapshot');
    task.triggerExecution.curation.reassessment = { writeId: 'fixture' };
    expect([...(await policy.allowedTools('task'))!].sort()).toEqual([
      'publish_reassessment_decision',
      'read_curation_sources',
      'read_reassessment_record',
      'read_trigger_source',
      'send_task',
    ]);
    expect(calls).toBe(3);
    revoked = true;
    await expect(policy.allowedTools('task')).rejects.toThrow('revoked');
    task.status = 'completed';
    await expect(policy.allowedTools('task')).rejects.toThrow('running task');
  });
});

describe('curation-cancellation', () => {
  it('records budget cancellation as a system action and aborts the active executor', async () => {
    const task = { id: 'task', status: 'running' };
    const finalize = mock(async (input: any) => ({ task: { ...task, status: input.status } }));
    const abort = mock(() => {});
    const service = new CancelTaskUseCase(
      { findById: async () => task, findByDependsOnTaskId: async () => [], findBySpawnedByTaskId: async () => [] } as any,
      {} as any,
      { abort } as any,
      { notifyUpdated() {} } as any,
      { debug() {}, warn() {}, error() {} } as any,
      { finalize } as any,
    );
    await service.execute(task.id, { actorType: 'system', summary: 'Budget reached', reason: 'curation-budget-exceeded' });
    expect(finalize.mock.calls[0]?.[0]).toMatchObject({ actorType: 'system', reason: 'curation-budget-exceeded', status: 'cancelled' });
    expect(abort).toHaveBeenCalledWith(task.id);
  });
});

describe('curation-completion', () => {
  it('requires every observed day to be published and never hides partial provider failure', () => {
    const batch = { purpose: 'chronicle' as const, sources: [{ localDate: '2026-09-06' }, { localDate: '2026-09-07' }] } as any;
    expect(curationCompletionState(batch, true, [], [])).toBe('partial');
    expect(curationCompletionState(batch, true, [], [{ localDate: '2026-09-06' }])).toBe('partial');
    expect(curationCompletionState(batch, true, [], batch.sources)).toBe('completed');
    const memory = { ...batch, purpose: 'memory' as const };
    expect(curationCompletionState(memory, true, [], [])).toBe('completed');
    expect(curationCompletionState(memory, false, [], [])).toBe('partial');
    expect(curationCompletionState(memory, true, [{ status: 'completed' }, { status: 'failed' }], [])).toBe('partial');
    expect(curationCompletionState(memory, true, [{ status: 'completed' }, { status: 'unknown' }], [])).toBe('unknown');
    expect(curationCompletionState(memory, true, [{ status: 'running' }], [])).toBe('unknown');
  });
});

describe('curation-lease-authority', () => {
  it('rejects a previous task after the same batch is reserved by a retry', async () => {
    const principalId = randomUUID();
    const oldAuthority = { principalId, target: { type: 'user', id: principalId }, batchId: randomUUID(), policyVersion: 1, leaseToken: randomUUID() };
    let taskAuthority = oldAuthority;
    let status = 'running';
    const batch = {
      authority: { ...oldAuthority },
      state: 'running',
      leaseToken: oldAuthority.leaseToken,
      leaseUntil: new Date(Date.now() + 60_000),
      purpose: 'chronicle',
      sources: [],
    };
    const service = new CurationSourceAccessService(
      {
        getRepository: (entity: unknown) => ({
          findOneBy: async () => (entity === TaskEntity ? { status, triggerExecution: { curation: taskAuthority } } : batch),
        }),
      } as any,
      { principal: async () => principalId, setting: async () => ({ version: 1, chroniclesEnabled: true, policy: {} }) } as any,
      {} as any,
    );
    await service.authorize('old-task');
    batch.leaseToken = randomUUID();
    batch.authority = { ...oldAuthority, leaseToken: batch.leaseToken };
    await expect(service.authorize('old-task')).rejects.toThrow('lease expired');
    taskAuthority = batch.authority;
    expect((await service.authorize('retry-task')).authority.leaseToken).toBe(batch.leaseToken);
    for (status of ['cancelled', 'failed', 'completed', 'pending']) {
      await expect(service.authorize('retry-task')).rejects.toThrow('active running task');
    }
  });
});

describe('curation-prompt-version', () => {
  it('identifies exact task instructions without storing them in the version field', () => {
    const original = 'Curate the authorized batch. Preserve supported decisions.';
    expect(curationPromptVersion(original)).toMatch(/^curation-task-sha256:[a-f0-9]{64}$/);
    expect(curationPromptVersion(original)).toBe(curationPromptVersion(original));
    expect(curationPromptVersion(original + ' Include outcomes.')).not.toBe(curationPromptVersion(original));
    expect(curationPromptVersion(original)).not.toContain('Preserve supported decisions');
  });
});

describe('history-curation-runtime-readiness', () => {
  it('requires configured curation agencies and never looks up an external memory runtime', async () => {
    const lookup = mock(() => {
      throw new Error('External runtime lookup is forbidden');
    });
    const service = new HistoryCurationService(
      { getRepository: () => ({ find: async () => [], findOneBy: async () => ({ id: '00000000-0000-4000-8000-000000000101' }) }) } as any,
      { setting: async () => ({ chronicleModelId: null }) } as any,
      {} as any,
      { get: lookup } as any,
      {} as any,
    );
    await expect(
      service.validateAgency('memory', false, '00000000-0000-4000-8000-000000000101', null, { type: 'user', id: '00000000-0000-4000-8000-000000000099' }),
    ).rejects.toThrow('flat explicit line graph');
    await expect(service.validateAgency('chronicle', false)).rejects.toThrow('Chronicle Curation');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('keeps Chronicle runtime binding isolated to the captured principal and project', async () => {
    let principal = 'account-a';
    const settings = new Map<string, any>([
      [
        'account-a:project-a',
        { id: 's-a', version: 1, scopeType: 'project', scopeId: 'project-a', chroniclesEnabled: false, policy: { enabled: false }, rules: [] },
      ],
      [
        'account-b:project-a',
        { id: 's-b', version: 1, scopeType: 'project', scopeId: 'project-a', chroniclesEnabled: false, policy: { enabled: false }, rules: [] },
      ],
    ]);
    const history = {
      principal: async () => principal,
      setting: async (projectId: string) => settings.get(`${principal}:${projectId}`),
      configure: async (input: any) => {
        const target = settings.get(`${principal}:${input.projectId}`);
        Object.assign(target, { chronicleModelId: input.chronicleModelId });
        return target;
      },
    };
    const service = new HistoryCurationService({} as any, history as any, {} as any, {} as any, {} as any);
    service.validateAgency = async () => [] as any;
    await service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'model-a', expectedPrincipal: 'account-a' });
    principal = 'account-b';
    await service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'model-b', expectedPrincipal: 'account-b' });
    expect(settings.get('account-a:project-a').chronicleModelId).toBe('model-a');
    expect(settings.get('account-b:project-a').chronicleModelId).toBe('model-b');
    await expect(service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'model-c', expectedPrincipal: 'account-a' })).rejects.toThrow(
      'account changed',
    );
    expect(settings.get('account-a:project-a').chroniclesEnabled).toBe(false);
  });

  it('rejects a captured Chronicle batch after switching the authenticated account', async () => {
    const service = new HistoryCurationService(
      {
        getRepository() {
          throw new Error('must not resolve another account runtime');
        },
      } as any,
      { principal: async () => 'account-b' } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(service.validateAgency('chronicle', false, undefined, 'model-a', { type: 'user', id: 'account-a' }, 'account-a')).rejects.toThrow(
      'account changed',
    );
  });
  it('validates image capability when replacing an active Chronicle runtime', async () => {
    const configure = mock();
    const service = new HistoryCurationService(
      {} as any,
      {
        principal: async () => 'account-a',
        setting: async (project: string) =>
          project
            ? { id: 's', version: 1, scopeType: 'project', scopeId: project, chroniclesEnabled: true }
            : { policy: { enabled: true }, rules: [{ authorized: true, projectId: 'project-a' }] },
        configure,
      } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    let requestedImages = false;
    service.validateAgency = async (_purpose, images) => {
      requestedImages = images;
      throw new Error('image-capable model required');
    };
    await expect(service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'text-only', expectedPrincipal: 'account-a' })).rejects.toThrow(
      'image-capable',
    );
    expect(requestedImages).toBe(true);
    expect(configure).not.toHaveBeenCalled();
  });
});

describe('history-curation-scheduling', () => {
  it('coalesces overlapping automatic ticks without consuming sources or advancing another scope', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const scopes: (string | undefined)[] = [];
    const updates: string[] = [];
    let collections = 0;
    let selections = 0;
    const query = {
      where: () => query,
      andWhere: () => query,
      orderBy: () => query,
      addOrderBy: () => query,
      take: (limit: number) => {
        expect(limit).toBe(100);
        return query;
      },
      getMany: async () => {
        selections++;
        return [];
      },
    };
    const service = new HistoryCurationService(
      {
        getRepository: () => ({
          createQueryBuilder: () => query,
          update: async (id: string) => {
            updates.push(id);
          },
        }),
      } as any,
      {
        setting: async (scope?: string) => {
          scopes.push(scope);
          return { id: scope ?? 'personal', policy: { enabled: false }, chroniclesEnabled: false };
        },
        expire: async () => {},
      } as any,
      { recoverExpired: async () => {} } as any,
      {} as any,
      {
        collect: async () => {
          collections++;
          await gate;
        },
      } as any,
    );
    const first = service.run();
    await service.runScheduled('project');
    await service.runScheduled();
    await expect(service.run()).rejects.toThrow('already running');
    expect(scopes).toEqual([undefined]);
    expect(updates).toEqual([]);
    expect(selections).toBe(0);
    release();
    await first;
    expect(collections).toBe(1);
    await service.runScheduled('project');
    expect(collections).toBe(2);
    expect(updates).toEqual(['personal', 'project']);
    expect(selections).toBe(1);
    await service.onModuleDestroy();
    await service.runScheduled();
    expect(collections).toBe(2);
  });

  it('does not swallow operational errors and releases the worker for the next tick', async () => {
    let attempts = 0;
    const service = new HistoryCurationService(
      {} as any,
      {
        setting: async () => {
          attempts++;
          throw new Error('database unavailable');
        },
      } as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(service.runScheduled()).rejects.toThrow('database unavailable');
    await expect(service.runScheduled()).rejects.toThrow('database unavailable');
    expect(attempts).toBe(2);
  });
});

describe('memory-curation-audit.service', () => {
  describe('MemoryCurationAuditService', () => {
    it('blocks changed arguments in the same unresolved provider store', async () => {
      const write = mock(async () => 'must not run');
      const save = mock(async () => {
        throw new Error('must not persist another intent');
      });
      const queries: any[] = [];
      const service = new MemoryCurationAuditService(
        {
          findOne: async ({ where }: any) => {
            queries.push(where);
            return where.status === 'unknown' ? { id: 'earlier-unknown' } : null;
          },
          save,
        } as any,
        {
          findOne: async () => ({
            id: 'new-task',
            triggerExecution: {
              id: 'trigger',
              curation: {
                batchId: 'new-batch',
                principalId: 'owner',
                target: { type: 'user', id: 'owner' },
              },
            },
          }),
        } as any,
      );
      await expect(
        service.execute({
          taskId: 'new-task',
          backend: 'investigative' as any,
          scopeType: 'user' as any,
          operation: 'mempalace_add_drawer',
          args: { wing: 'different' },
          sourceIds: ['source'],
          write,
        }),
      ).rejects.toThrow('store requires provider reconciliation');
      expect(queries[1]).toEqual({ backend: 'investigative', scopeType: 'user', scopeId: 'owner', status: 'unknown' });
      expect(write).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    });
    it('does not resurrect a superseded write on retry', async () => {
      const write = mock(async () => 'new');
      const service = new MemoryCurationAuditService(
        { findOne: async () => ({ status: 'completed', result: 'historical', supersededByBatchId: 'reassessment' }) } as any,
        { findOne: async () => ({ id: 'task-1', triggerExecution: { id: 'event-1' } }) } as any,
      );
      await expect(
        service.execute({
          taskId: 'task-1',
          backend: 'operational' as any,
          scopeType: 'user' as any,
          operation: 'memory_write_page',
          args: { path: 'x' },
          write,
        }),
      ).rejects.toThrow('Superseded');
      expect(write).not.toHaveBeenCalled();
    });
    it('rejects writes without immutable trigger provenance', async () => {
      const service = new MemoryCurationAuditService({} as any, { findOne: async () => ({ id: 'task-1', triggerExecution: null }) } as any);
      await expect(
        service.execute({ taskId: 'task-1', backend: 'operational' as any, scopeType: 'user' as any, operation: 'memory_write_page', write: async () => null }),
      ).rejects.toThrow('immutable trigger provenance');
    });

    it('returns the completed result for an identical retry without writing twice', async () => {
      const write = mock(async () => 'new');
      const service = new MemoryCurationAuditService(
        { findOne: async () => ({ status: 'completed', result: 'saved' }) } as any,
        { findOne: async () => ({ id: 'task-1', triggerExecution: { id: 'event-1' } }) } as any,
      );
      const result = await service.execute({
        taskId: 'task-1',
        backend: 'operational' as any,
        scopeType: 'project' as any,
        operation: 'memory_write_page',
        args: { path: 'x' },
        write,
      });
      expect(result).toBe('saved');
      expect(write).not.toHaveBeenCalled();
    });
  });
});

describe('history-source-only-prompts', () => {
  it('keeps no-op audit in Lilka task output rather than either provider', () => {
    expect(MEMORY_MANAGER_PROMPT_VERSION).toBe('native-memory-v11-sqlite');
    for (const prompt of [OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT]) {
      expect(prompt).toContain('Your curation activity is not source evidence');
      expect(prompt).toContain('A no-op must not create an operational page');
      expect(prompt).toContain('Keep that audit in the Lilka task output');
      expect(prompt).toContain('Use exactly target.type as scopeType');
      expect(prompt).toContain('reread the server target and correct your call');
      expect(prompt).toContain('a genuine no-op remains valid');
      expect(prompt).toContain('supplying operation to list_operational_memory_tools');
      expect(prompt).toContain('Put every required provider field inside arguments');
      expect(prompt).toContain('supply sourceIds at the wrapper top level');
      expect(prompt).toContain('do not retry that unresolved operation or invent success');
      expect(prompt).toContain('storeLifecycle with source=lilka');
      expect(prompt).toContain('Provider errors do not prove emptiness');
    }
  });
});
