import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { IMPROVEMENT_PROPOSAL_CREATOR } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import { ImprovementCompensationService } from '@/server/lilka/improvements/domain/services/improvement-compensation.service';
import { agencyImprovementVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { LearningAgencyGraphService } from '@/server/lilka/improvements/domain/services/learning-agency-graph.service';
import { LearningEngineSuggestionService } from '@/server/lilka/improvements/domain/services/learning-engine-suggestion.service';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { MemoryProposalTargetService } from '@/server/lilka/improvements/domain/services/memory-proposal-target.service';
import { CurationStageBindingsSchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { LearningSignalInputSchema } from '@/server/lilka/improvements/domain/learning-signal.types';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { ImprovementProposalApplierService } from '@/server/lilka/improvements/domain/services/improvement-proposal-applier.service';
import { improvementTargetVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { LearningSignalService } from '@/server/lilka/improvements/domain/services/learning-signal.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

async function fixture(
  scopeType = MemoryStoreScopeType.PROJECT,
  automatic = false,
  evaluationControl?: { passed: boolean; calls: number; after?: () => Promise<void> },
) {
  const root = await mkdtemp(join(tmpdir(), 'lilka-learning-runtime-'));
  const options = { type: 'sqlite' as const, database: join(root, 'fixture.sqlite'), entities: [LILKA_SQLITE_ENTITIES], synchronize: true };
  let db = await new DataSource(options).initialize();
  let grantAllowed = false;
  const principal = randomUUID(),
    other = randomUUID();
  await db.getRepository(UserSettingsEntity).save({ id: principal, activeAccountId: principal });
  const project = await db.getRepository(ProjectEntity).save({ name: 'Owned project' });
  const agent = await db.getRepository(AgentEntity).save({ name: 'Worker', scopeProjectId: project.id, systemPrompt: 'Preserve existing responsibility.' });
  const scope = { type: scopeType, id: scopeType === MemoryStoreScopeType.USER ? principal : project.id };
  await db.getRepository(HistorySettingEntity).save({
    principalId: principal,
    scopeType,
    scopeId: scope.id,
    deviceId: randomUUID(),
    policy: HistoryPolicySchema.parse({}),
    rules: [],
    version: 1,
    enabledAfter: new Date(),
  });
  const source = await db.getRepository(HistorySourceEntity).save({
    principalId: principal,
    projectId: project.id,
    deviceId: randomUUID(),
    sourceKey: randomUUID(),
    kind: 'conversation',
    policyVersion: 1,
    hash: 'a'.repeat(64),
    observedAt: new Date(),
    localDate: '2026-10-05',
    textPath: 'synthetic-evidence',
    byteSize: 0,
  });
  const engineInput = { backend: MemoryBackendKind.OPERATIONAL, scope, project };
  let engines = new MemoryEngineStoreService(db);
  const run = await engines.beginRun(engineInput, { originKey: randomUUID(), principalId: principal, sourceIds: [source.id], kind: 'extraction' });
  const batchId = randomUUID(),
    leaseToken = randomUUID();
  const authority = { principalId: principal, target: scope, batchId, leaseToken, policyVersion: 1, engineRunId: run.id };
  await db.getRepository(CurationBatchEntity).save({
    id: batchId,
    batchKey: randomUUID(),
    purpose: 'memory',
    state: 'running',
    authority,
    sources: [{ id: source.id, hash: source.hash, kind: 'conversation', observedAt: new Date().toISOString(), localDate: source.localDate }],
    leaseToken,
    leaseUntil: new Date(Date.now() + 600_000),
  });
  const access = () =>
    new MemoryEngineAccessService(
      { execute: () => db.getRepository(UserSettingsEntity).findOneByOrFail({ id: principal }) } as never,
      db.getRepository(ProjectEntity),
      db.getRepository(TaskEntity),
    );
  const makeRuntime = () => {
    const authorityService = new MemoryEngineProposalAuthorityService(access(), db);
    const repository = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
    let evolution: MemoryEngineEvolutionService;
    let suggestions: LearningEngineSuggestionService;
    let compensation: ImprovementCompensationService;
    const nativeStore = new NativeMemoryStoreService(db);
    const projection = new NativeMemoryProjectionService(nativeStore);
    projection.root = async () => join(root, 'projection');
    const gateway = new ScopedMemoryMcpGateway(
      nativeStore,
      projection,
      new MemoryMcpToolPolicyService(),
      new NativeMemoryMigrationService(nativeStore, projection),
    );
    const skillFilesystem = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
    Object.defineProperty(skillFilesystem, 'skillsDir', { value: join(root, 'skills') });
    const skillMutations = new SkillMutationService(db, skillFilesystem);
    const memoryTargets = new MemoryProposalTargetService({ execute: async () => [{ project }, null] } as never, gateway, access(), nativeStore);
    const graph = new LearningAgencyGraphService(db, access());
    const applier = new ImprovementProposalApplierService(
      { execute: (id: string) => db.getRepository(AgentEntity).findOneByOrFail({ id: id as never }) } as never,
      {
        execute: async (id: string, change: object) => {
          await db.getRepository(AgentEntity).update(id, change);
          return db.getRepository(AgentEntity).findOneByOrFail({ id: id as never });
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        execute: async (permission: ToolCallPermissionEntity) => {
          if (grantAllowed) return db.getRepository(ToolCallPermissionEntity).save(permission);
          throw new Error('CONTROLLED_GRANT_FAILED');
        },
      } as never,
      { assertAllowed: async () => {} } as never,
      memoryTargets,
      {
        get: (token: unknown) =>
          token === MemoryEngineEvolutionService
            ? evolution
            : token === ImprovementCompensationService
              ? compensation
              : token === LearningAgencyGraphService
                ? graph
                : undefined,
      } as never,
      authorityService,
      db,
    );
    const apply = new ApplyImprovementProposalUseCase(
      new QueryImprovementProposalByIdUseCase(repository, authorityService),
      repository,
      applier,
      { get: () => undefined } as never,
      db,
    );
    const create = new CreateImprovementProposalUseCase(
      repository,
      undefined,
      { execute: async () => ({ autoApplyImprovementProposals: automatic }) } as never,
      apply,
      { canAutoApply: async () => true } as never,
      undefined,
      { assertAllowed: async () => {} } as never,
      authorityService,
    );
    compensation = new ImprovementCompensationService(db, access(), {
      get: (token: unknown) =>
        token === IMPROVEMENT_PROPOSAL_CREATOR
          ? create
          : token === MemoryEngineProposalAuthorityService
            ? authorityService
            : token === MemoryProposalTargetService
              ? memoryTargets
              : token === SkillMutationService
                ? skillMutations
                : undefined,
    } as never);
    const bindings = CurationStageBindingsSchema.parse([
      {
        stepId: randomUUID(),
        agencyId: randomUUID(),
        stage: 'operational',
        agentId: agent.id,
        modelId: randomUUID(),
        systemPrompt: 'Controlled evaluator snapshot',
        description: 'Controlled fixture',
        allowedNextStepIds: [],
        modelSnapshot: { providerId: randomUUID(), name: 'fixture', supportsTools: true, supportsStreaming: true, interactionKind: 'generative' },
      },
    ]);
    const fingerprint = createHash('sha256').update(JSON.stringify(bindings)).digest('hex');
    const evaluator = {
      capture: async () => ({ bindings, fingerprint }),
      evaluate: async () => {
        if (!evaluationControl) throw new Error('No fixture model configured');
        evaluationControl.calls++;
        await evaluationControl.after?.();
        return {
          passed: evaluationControl.passed,
          isolated: true,
          executorSnapshot: bindings,
          executorFingerprint: fingerprint,
          cases: [{ id: 'controlled', passed: evaluationControl.passed }],
        };
      },
    };
    evolution = new MemoryEngineEvolutionService(engines, access(), evaluator as never, create);
    suggestions = new LearningEngineSuggestionService(db, access(), engines, evolution);
    const learning = new LearningSignalService(
      db,
      { authorize: async () => ({ authority, batch: await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId }) }) } as never,
      engines,
      access(),
      { get: (token: unknown) => (token === LearningEngineSuggestionService ? suggestions : create) } as never,
    );
    return { learning, authorityService, repository, apply, create, applier, suggestions, nativeStore, memoryTargets, compensation, skillMutations };
  };
  let runtime = makeRuntime();
  const input = { scopeType, ...(scopeType === MemoryStoreScopeType.PROJECT ? { projectId: project.id } : {}), expectedPrincipal: principal };
  const signal = {
    version: 1,
    category: 'behavior',
    problem: 'Missing a final verification',
    cause: { status: 'confirmed', explanation: 'Synthetic trace confirms omission' },
    sourceIds: [source.id],
    routes: [
      {
        targetType: ImprovementTargetType.AGENT_PROMPT,
        targetId: agent.id,
        title: 'Verify the result',
        reason: 'Verified omission',
        proposedChange: { expectedVersion: improvementTargetVersion(agent.systemPrompt), systemPromptDelta: 'Verify the observed result before completing.' },
        validationPlan: 'Read persisted prompt and execute controlled verification.',
        dependsOn: [],
      },
    ],
  };
  return {
    ...runtime,
    principal,
    other,
    project,
    agent,
    source,
    run,
    batchId,
    signal,
    input,
    db: () => db,
    engines: () => engines,
    engineInput,
    async restart() {
      await db.destroy();
      db = await new DataSource({ ...options, synchronize: false }).initialize();
      engines = new MemoryEngineStoreService(db);
      runtime = makeRuntime();
      return runtime;
    },
    allowGrant() {
      grantAllowed = true;
    },
    async close() {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    },
  };
}

describe('learning diagnoses through durable completed-batch routing', () => {
  for (const type of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
    it(`prepares an owned ${type} engine draft, evaluates before proposing and activates only after approval`, async () => {
      const evaluation = { passed: true, calls: 0 };
      const f = await fixture(type, false, evaluation);
      try {
        const original = await f.engines().read(f.engineInput);
        const candidate = structuredClone(original.revision.document);
        candidate.stages[0].prompt += '\nPreserve observed feedback provenance.';
        expect((await f.learning.resources(f.input)).resources.some((resource) => resource.targetType === 'memory_engine')).toBe(true);
        const signal = {
          ...f.signal,
          category: 'engine',
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.MEMORY_ENGINE,
              targetId: original.definition.id,
              proposedChange: { action: 'revise-engine', document: candidate, expectedBindingRevision: original.binding.revision },
            },
          ],
        };
        await f.learning.publish(randomUUID(), [signal]);
        await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
        await f
          .engines()
          .updateRun(f.engineInput, { runId: f.run.id, expectedRevision: f.run.revision, state: 'completed', checkpoint: { extractionCompleted: true } });
        await f.learning.drain(f.batchId);
        const [saved] = await f.learning.list(f.input);
        expect(saved.state).toBe('proposed');
        expect(saved.engineExecution?.state).toBe('completed');
        expect(saved.engineExecution?.durationMs).toBeGreaterThanOrEqual(0);
        expect((await f.learning.status(f.input)).running).toBe(0);
        expect(evaluation.calls).toBe(2);
        const proposal = await f.repository.findById(saved.proposalIds[0]);
        expect(proposal!.status).toBe('pending');
        expect(proposal!.projectId).toBe(type === MemoryStoreScopeType.PROJECT ? f.project.id : null);
        expect(proposal!.metadata!.engineOwner).toEqual(f.engineInput.scope);
        expect(typeof proposal!.proposedChange!.evaluationId).toBe('string');
        expect((await f.engines().read(f.engineInput)).binding.revision).toBe(original.binding.revision);
        await f.apply.execute(proposal!.id);
        expect((await f.engines().read(f.engineInput)).binding.revision).toBe(original.binding.revision + 1);
        expect((await f.engines().read(f.engineInput)).revision.document).toEqual(candidate);
        await f.learning.drain(f.batchId);
        expect(evaluation.calls).toBe(2);
      } finally {
        await f.close();
      }
    });
  }
  it('does not evaluate an unfinished extraction or accept a model-supplied evaluation flag', async () => {
    const evaluation = { passed: true, calls: 0 };
    const f = await fixture(MemoryStoreScopeType.PROJECT, false, evaluation);
    try {
      const original = await f.engines().read(f.engineInput);
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          category: 'engine',
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.MEMORY_ENGINE,
              targetId: original.definition.id,
              proposedChange: {
                action: 'revise-engine',
                document: original.revision.document,
                expectedBindingRevision: original.binding.revision,
                evaluationPassed: true,
              },
            },
          ],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      expect(evaluation.calls).toBe(0);
      expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(0);
      const [saved] = await f.learning.list(f.input);
      expect(saved.state).toBe('failed');
    } finally {
      await f.close();
    }
    const g = await fixture(MemoryStoreScopeType.PROJECT, false, evaluation);
    try {
      const original = await g.engines().read(g.engineInput);
      await g.learning.publish(randomUUID(), [
        {
          ...g.signal,
          category: 'engine',
          routes: [
            {
              ...g.signal.routes[0],
              targetType: ImprovementTargetType.MEMORY_ENGINE,
              targetId: original.definition.id,
              proposedChange: { action: 'revise-engine', document: original.revision.document, expectedBindingRevision: original.binding.revision },
            },
          ],
        },
      ]);
      await g.db().getRepository(CurationBatchEntity).update(g.batchId, { state: 'completed' });
      await g.learning.drain(g.batchId);
      expect(evaluation.calls).toBe(0);
      const [saved] = await g.learning.list(g.input);
      expect(saved.errorCode).toBe('LEARNING_ENGINE_EXTRACTION_NOT_COMPLETED');
      expect(saved.proposalIds).toHaveLength(0);
    } finally {
      await g.close();
    }
  });
  for (const revoke of ['source', 'account', 'disabled'] as const) {
    it(`rechecks ${revoke} authority after evaluation and leaves no activation proposal`, async () => {
      const evaluation: { passed: boolean; calls: number; after?: () => Promise<void> } = { passed: true, calls: 0 };
      const f = await fixture(MemoryStoreScopeType.PROJECT, false, evaluation);
      try {
        const original = await f.engines().read(f.engineInput);
        await f.learning.publish(randomUUID(), [
          {
            ...f.signal,
            category: 'engine',
            routes: [
              {
                ...f.signal.routes[0],
                targetType: ImprovementTargetType.MEMORY_ENGINE,
                targetId: original.definition.id,
                proposedChange: { action: 'revise-engine', document: original.revision.document, expectedBindingRevision: original.binding.revision },
              },
            ],
          },
        ]);
        await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
        await f.engines().updateRun(f.engineInput, { runId: f.run.id, expectedRevision: f.run.revision, state: 'completed', checkpoint: {} });
        evaluation.after = async () => {
          if (evaluation.calls < 2) return;
          if (revoke === 'source') await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'deleted' });
          else if (revoke === 'account') await f.db().getRepository(UserSettingsEntity).update(f.principal, { activeAccountId: f.other });
          else {
            const active = await f.engines().read(f.engineInput);
            await f
              .engines()
              .configure(f.engineInput, { expectedRevision: active.binding.revision, configuration: { ...active.binding.configuration, enabled: false } });
          }
        };
        await f.learning.drain(f.batchId);
        const rows = await f.db().query('SELECT payload FROM learning_signals');
        const saved = JSON.parse(rows[0].payload);
        expect(saved.state).toBe('failed');
        expect(saved.proposalIds).toHaveLength(0);
        expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(0);
        expect((await f.engines().read(f.engineInput)).binding.revision).toBe(original.binding.revision + (revoke === 'disabled' ? 1 : 0));
        expect((await f.engines().read(f.engineInput)).revision.id).toBe(original.revision.id);
        expect(evaluation.calls).toBe(2);
      } finally {
        await f.close();
      }
    });
  }
  it('marks a persisted orphan evaluation interrupted without repeating model calls', async () => {
    const evaluation = { passed: true, calls: 0 };
    const f = await fixture(MemoryStoreScopeType.PROJECT, false, evaluation);
    try {
      const original = await f.engines().read(f.engineInput);
      const request = { action: 'revise-engine', document: original.revision.document, expectedBindingRevision: original.binding.revision };
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          category: 'engine',
          routes: [{ ...f.signal.routes[0], targetType: ImprovementTargetType.MEMORY_ENGINE, targetId: original.definition.id, proposedChange: request }],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.engines().updateRun(f.engineInput, { runId: f.run.id, expectedRevision: f.run.revision, state: 'completed', checkpoint: {} });
      const [signal] = await f.learning.list(f.input);
      const digest = createHash('sha256')
        .update(JSON.stringify({ signal: signal.fingerprint, request }))
        .digest('hex');
      await f
        .db()
        .query('INSERT INTO learning_engine_suggestions VALUES (?,?,?,?)', [
          `learning:${signal.id}:0`,
          digest,
          'running',
          JSON.stringify({ draftId: randomUUID(), startedAt: new Date(Date.now() - 500).toISOString() }),
        ]);
      await f.learning.drain(f.batchId);
      const [failed] = await f.learning.list(f.input);
      expect(failed.engineExecution?.state).toBe('failed');
      expect(failed.engineExecution?.errorCode).toBe('LEARNING_ENGINE_EVALUATION_INTERRUPTED');
      expect(failed.engineExecution?.durationMs).toBeGreaterThanOrEqual(500);
      expect((await f.learning.status(f.input)).running).toBe(0);
      expect(evaluation.calls).toBe(0);
    } finally {
      await f.close();
    }
  });
  it('keeps failed evaluation visible without recurring model calls; explicit retry reevaluates the same draft', async () => {
    const evaluation = { passed: false, calls: 0 };
    const f = await fixture(MemoryStoreScopeType.PROJECT, false, evaluation);
    try {
      const original = await f.engines().read(f.engineInput);
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          category: 'engine',
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.MEMORY_ENGINE,
              targetId: original.definition.id,
              proposedChange: { action: 'revise-engine', document: original.revision.document, expectedBindingRevision: original.binding.revision },
            },
          ],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.engines().updateRun(f.engineInput, { runId: f.run.id, expectedRevision: f.run.revision, state: 'completed', checkpoint: {} });
      for (let n = 0; n < 4; n++) await f.learning.drain(f.batchId);
      const [saved] = await f.learning.list(f.input);
      expect(saved.state).toBe('failed');
      expect(saved.errorCode).toBe('LEARNING_ENGINE_EVALUATION_FAILED');
      expect(evaluation.calls).toBe(2);
      expect(saved.proposalIds).toHaveLength(0);
      evaluation.passed = true;
      expect((await f.learning.resolve({ ...f.input, id: saved.id, expectedState: 'failed', resolution: 'retry' })).state).toBe('proposed');
      expect(evaluation.calls).toBe(4);
      expect(await f.db().query('SELECT id FROM memory_engine_drafts')).toHaveLength(1);
    } finally {
      await f.close();
    }
  });
  it('supports USER memory improvements from shared conversation without exporting private memory to the project', async () => {
    const f = await fixture(MemoryStoreScopeType.USER);
    try {
      await canonicalConversation(f);
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          category: 'preference',
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.MEMORY,
              targetId: null,
              proposedChange: { path: 'preferences/verification.md', body: 'Prefer explicit evidence.', expectedVersion: improvementTargetVersion(null) },
            },
          ],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [saved] = await f.learning.list(f.input);
      expect(saved.state).toBe('proposed');
      const proposal = await f.repository.findById(saved.proposalIds[0]);
      expect(proposal!.projectId).toBeNull();
      expect(proposal!.metadata!.memoryOwner).toEqual(f.engineInput.scope);
      await f.apply.execute(proposal!.id);
      expect((await f.nativeStore.read(f.engineInput, 'preferences/verification.md'))!.body).toBe('Prefer explicit evidence.');
      await f.db().getRepository(UserSettingsEntity).update(f.principal, { activeAccountId: f.other });
      await expect(f.memoryTargets.applyPrivate(f.principal, proposal!.proposedChange!)).rejects.toThrow('account changed');
    } finally {
      await f.close();
    }
  });
  it('reopens a committed skill package receipt before proposal status and avoids rerunning the anchored patch', async () => {
    let f = await fixture();
    try {
      const body = '---\nname: owned-package\ndescription: Owned package\n---\n\n# Instructions\nKeep the original procedure.\n';
      const skill = await f.skillMutations.create({ name: 'owned-package', description: 'Owned package', projectId: f.project.id, content: body });
      const beforeVersion = skillPackageVersion(skill, skill.files);
      const next = skill.files.map((file) => ({
        path: file.path,
        content: file.path === 'SKILL.md' ? `${file.content}Verify the observed result.\n` : file.content,
      }));
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          category: 'procedure',
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.SKILL,
              targetId: skill.id,
              proposedChange: {
                learningPackage: true,
                baseSkillVersion: beforeVersion,
                filePatches: [{ path: 'SKILL.md', before: body, after: next.find((file) => file.path === 'SKILL.md')!.content }],
              },
            },
          ],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [signal] = await f.learning.list(f.input);
      const original = await f.repository.findById(signal.proposalIds[0]);
      await f.compensation.capture(original!);
      await f.skillMutations.applyReviewedPackage({
        skillId: skill.id,
        projectId: f.project.id,
        expectedVersion: beforeVersion,
        files: next,
        operationKey: `learning:${original!.id}`,
      });
      const runtime = await f.restart();
      f = { ...f, ...runtime };
      const result = await f.apply.execute(original!.id);
      expect(result.applyResult.details.reconciled).toBe(true);
      expect(result.proposal.status).toBe('applied');
      const observed = await f.skillMutations.snapshotForCompensation(skill.id, f.project.id);
      expect(observed!.files.find((file) => file.path === 'SKILL.md')!.content.split('Verify the observed result.')).toHaveLength(2);
      expect(await f.db().query('SELECT operation_key FROM skill_package_requests')).toHaveLength(1);
    } finally {
      await f.close();
    }
  });
  it('restores the exact agency graph and removes only the reviewed appended verification step', async () => {
    const f = await fixture();
    try {
      const agency = await f.db().getRepository(AgencyEntity).save({ projectId: f.project.id, name: 'Flow', description: 'Owned flow' });
      const final = await f.db().getRepository(StepEntity).save({ agencyId: agency.id, name: 'Done', stepKind: 'final', allowedNextStepIds: [] });
      const start = await f
        .db()
        .getRepository(StepEntity)
        .save({ agencyId: agency.id, name: 'Work', agentId: f.agent.id, description: 'Do local work', stepKind: 'normal', allowedNextStepIds: [final.id] });
      await f.db().getRepository(AgencyEntity).update(agency.id, { entryStepId: start.id });
      const base = await f
        .db()
        .getRepository(AgencyEntity)
        .findOneOrFail({ where: { id: agency.id }, relations: { steps: true } });
      const verification = randomUUID();
      const graph = {
        entryStepId: start.id,
        steps: [
          { id: start.id, name: start.name, description: start.description, agentId: f.agent.id, stepKind: 'normal', allowedNextStepIds: [verification] },
          {
            id: verification,
            name: 'Verify',
            description: 'Read back local result',
            agentId: f.agent.id,
            stepKind: 'quality_gate',
            allowedNextStepIds: [final.id],
          },
          { id: final.id, name: final.name, description: null, agentId: null, stepKind: 'final', allowedNextStepIds: [] },
        ],
      };
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.AGENCY,
              targetId: agency.id,
              proposedChange: { action: 'replace_graph', expectedVersion: agencyImprovementVersion(base), graph },
            },
          ],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [signal] = await f.learning.list(f.input);
      await f.apply.execute(signal.proposalIds[0]);
      const inverse = await f.compensation.derive({ id: signal.proposalIds[0] });
      await f.apply.execute(inverse.id);
      const restored = await f
        .db()
        .getRepository(AgencyEntity)
        .findOneOrFail({ where: { id: agency.id }, relations: { steps: true } });
      expect(agencyImprovementVersion(restored)).toBe(agencyImprovementVersion(base));
      expect(await f.db().getRepository(StepEntity).findOneBy({ id: verification })).toBeNull();
      expect(restored.steps).toHaveLength(2);
    } finally {
      await f.close();
    }
  });
  it('records failed replay as visible runtime state and recovers its status on success', async () => {
    const f = await fixture();
    try {
      const original = f.learning.replayCompleted.bind(f.learning);
      f.learning.replayCompleted = async () => {
        throw new Error('Synthetic DB error with no private content');
      };
      const observe = f.learning as unknown as { observedReplay(): Promise<void> };
      await observe.observedReplay();
      expect((await f.learning.status(f.input)).replay.lastErrorCode).toBe('LEARNING_REPLAY_FAILED');
      expect(typeof (await f.learning.status(f.input)).replay.lastAttemptAt).toBe('string');
      f.learning.replayCompleted = original;
      await observe.observedReplay();
      expect((await f.learning.status(f.input)).replay.lastErrorCode).toBeNull();
      expect(typeof (await f.learning.status(f.input)).replay.lastSuccessAt).toBe('string');
    } finally {
      await f.close();
    }
  });
  it('checks scoped queue counts beyond the list window and blocks apply while engine is disabled', async () => {
    const f = await fixture();
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      const [signal] = await f.learning.list(f.input);
      for (let n = 0; n < 105; n++) {
        const copy = { ...signal, id: randomUUID(), fingerprint: randomUUID() };
        await f.db().query('INSERT INTO learning_signals VALUES (?,?,?,?)', [copy.id, copy.batchId, copy.fingerprint, JSON.stringify(copy)]);
      }
      const foreign = { ...signal, id: randomUUID(), fingerprint: randomUUID(), scope: { type: 'project', id: randomUUID() } };
      await f.db().query('INSERT INTO learning_signals VALUES (?,?,?,?)', [foreign.id, foreign.batchId, foreign.fingerprint, JSON.stringify(foreign)]);
      expect((await f.learning.status(f.input)).queued).toBe(106);
      expect(await f.learning.list(f.input)).toHaveLength(100);
      // Keep one normal signal for the execution gate after testing the full queue.
      await f.db().query('DELETE FROM learning_signals WHERE id<>?', [signal.id]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [ready] = await f.learning.list(f.input);
      const active = await f.engines().read(f.engineInput);
      await f
        .engines()
        .configure(f.engineInput, { expectedRevision: active.binding.revision, configuration: { ...active.binding.configuration, enabled: false } });
      await expect(f.apply.execute(ready.proposalIds[0])).rejects.toThrow('LEARNING_ENGINE_DISABLED');
      expect((await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt).toBe('Preserve existing responsibility.');
    } finally {
      await f.close();
    }
  });
  it('rejects a failed CAS capture and later restores A rather than an unrelated intermediate owner edit B', async () => {
    const f = await fixture();
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [signal] = await f.learning.list(f.input);
      await f.db().getRepository(AgentEntity).update(f.agent.id, { systemPrompt: 'Intermediate owner edit B' });
      await expect(f.apply.execute(signal.proposalIds[0])).rejects.toThrow('base differs');
      expect(await f.db().query('SELECT id FROM improvement_effect_snapshots')).toHaveLength(0);
      await f.db().getRepository(AgentEntity).update(f.agent.id, { systemPrompt: 'Preserve existing responsibility.' });
      await f.apply.execute(signal.proposalIds[0]);
      const inverse = await f.compensation.derive({ id: signal.proposalIds[0] });
      await f.apply.execute(inverse.id);
      expect((await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt).toBe('Preserve existing responsibility.');
    } finally {
      await f.close();
    }
  });
  for (const laterGrant of [false, true]) {
    it(`compensates prompt plus skill permission with full binding CAS (later grant ${laterGrant})`, async () => {
      const f = await fixture();
      try {
        const skill = await f
          .db()
          .getRepository(SkillEntity)
          .save({ name: 'Owned instructions', description: 'Local instructions', originProjectId: f.project.id });
        f.allowGrant();
        await f.learning.publish(randomUUID(), [
          { ...f.signal, routes: [{ ...f.signal.routes[0], proposedChange: { ...f.signal.routes[0].proposedChange, attachSkillId: skill.id } }] },
        ]);
        await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
        await f.learning.drain(f.batchId);
        const [signal] = await f.learning.list(f.input);
        await f.apply.execute(signal.proposalIds[0]);
        expect(await f.db().getRepository(ToolCallPermissionEntity).count()).toBe(1);
        const inverse = await f.compensation.derive({ id: signal.proposalIds[0] });
        if (laterGrant) {
          const second = await f
            .db()
            .getRepository(SkillEntity)
            .save({ name: 'Later instructions', description: 'Local instructions', originProjectId: f.project.id });
          await f
            .db()
            .getRepository(ToolCallPermissionEntity)
            .save({ agentId: f.agent.id, skillId: second.id as never, kind: ToolCallPermissionKind.SKILL });
          await expect(f.apply.execute(inverse.id)).rejects.toThrow('changed');
          expect(await f.db().getRepository(ToolCallPermissionEntity).count()).toBe(2);
        } else {
          await f.apply.execute(inverse.id);
          expect(await f.db().getRepository(ToolCallPermissionEntity).count()).toBe(0);
          expect((await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt).toBe('Preserve existing responsibility.');
        }
      } finally {
        await f.close();
      }
    });
  }
  it('derives a manual compensating prompt proposal, restores only that effect and rejects stale/forged inverses', async () => {
    const f = await fixture(MemoryStoreScopeType.PROJECT, true);
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [saved] = await f.learning.list(f.input);
      const rollback = await f.compensation.derive({ id: saved.proposalIds[0], expectedPrincipal: f.principal });
      expect(rollback.status).toBe('pending');
      const forged = { ...rollback, proposedChange: { ...rollback.proposedChange, expectedVersion: 'forged' } };
      await expect(f.applier.apply(forged)).rejects.toThrow('Compensation differs');
      await f.apply.execute(rollback.id);
      expect((await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt).toBe('Preserve existing responsibility.');
      await expect(f.apply.execute(rollback.id)).rejects.toThrow('already applied');
      await f
        .db()
        .query('UPDATE improvement_compensation_effects SET payload=? WHERE id=?', [
          JSON.stringify({ state: 'applying', originalProposalId: saved.proposalIds[0] }),
          rollback.id,
        ]);
      const result = await f.applier.apply(rollback);
      expect(result.details.reconciled).toBe(true);
      await f.db().getRepository(AgentEntity).update(f.agent.id, { systemPrompt: 'Later owner edit' });
      await expect(f.applier.apply(rollback)).rejects.toThrow('changed');
    } finally {
      await f.close();
    }
  });
  it('compensates a newly created private memory with a tombstone and persisted readback', async () => {
    const f = await fixture(MemoryStoreScopeType.USER);
    try {
      await f.learning.publish(randomUUID(), [
        {
          ...f.signal,
          routes: [
            {
              ...f.signal.routes[0],
              targetType: ImprovementTargetType.MEMORY,
              targetId: null,
              proposedChange: { path: 'preferences/restore.md', body: 'Temporary preference.', expectedVersion: improvementTargetVersion(null) },
            },
          ],
        },
      ]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [signal] = await f.learning.list(f.input);
      await f.apply.execute(signal.proposalIds[0]);
      const inverse = await f.compensation.derive({ id: signal.proposalIds[0], expectedPrincipal: f.principal });
      await f.apply.execute(inverse.id);
      expect(await f.nativeStore.read(f.engineInput, 'preferences/restore.md')).toBeNull();
      expect((await f.nativeStore.all(f.engineInput)).some((record) => record.path === 'preferences/restore.md' && record.deleted)).toBe(true);
    } finally {
      await f.close();
    }
  });
  it('publishes once, waits for completion, restarts, autoapplies through existing policy and reads the result', async () => {
    const f = await fixture(MemoryStoreScopeType.PROJECT, true);
    try {
      const first = await f.learning.publish(randomUUID(), [f.signal]);
      expect(await f.learning.publish(randomUUID(), [f.signal])).toEqual(first);
      await expect(f.learning.publish(randomUUID(), [{ ...f.signal, problem: 'Changed publication' }])).rejects.toThrow('PUBLICATION_CHANGED');
      expect(await f.learning.drain(f.batchId)).toEqual({ proposed: 0 });
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      const runtime = await f.restart();
      await runtime.learning.replayCompleted();
      const [saved] = await runtime.learning.list(f.input);
      expect(saved.state).toBe('proposed');
      expect(saved.proposalIds).toHaveLength(1);
      const proposal = await runtime.repository.findById(saved.proposalIds[0]);
      expect(proposal!.status).toBe('applied');
      expect((await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt).toBe(
        'Preserve existing responsibility.\n\nVerify the observed result before completing.',
      );
      expect(await runtime.learning.drain(f.batchId)).toEqual({ proposed: 0 });
      expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(1);
    } finally {
      await f.close();
    }
  });
  it('bounds automatic retries, revalidates evidence on manual retry and preserves independent failures', async () => {
    const f = await fixture();
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'deleted' });
      for (let i = 0; i < 5; i++) await f.learning.drain(f.batchId);
      let [saved] = await f.learning.list(f.input);
      expect(saved.state).toBe('failed');
      expect(saved.attempts).toBe(3);
      expect(saved.errorCode).toBe('LEARNING_SOURCE_REVOKED');
      expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(0);
      await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'available' });
      saved = await f.learning.resolve({ ...f.input, id: saved.id, expectedState: 'failed', resolution: 'retry' });
      expect(saved.state).toBe('proposed');
      expect(saved.attempts).toBe(1);
      expect(saved.proposalIds).toHaveLength(1);
      await expect(f.learning.resolve({ ...f.input, id: saved.id, expectedState: 'failed', resolution: 'retry' })).rejects.toThrow('changed');
      const catalog = await f.learning.resources(f.input);
      expect(catalog.resources.some((resource) => resource.targetId === f.agent.id)).toBe(true);
      const foreignProject = await f.db().getRepository(ProjectEntity).save({ name: 'Other project' });
      const foreign = await f
        .db()
        .getRepository(AgentEntity)
        .save({ name: 'Other worker', scopeProjectId: foreignProject.id, systemPrompt: 'Private other project instruction' });
      expect(JSON.stringify(await f.learning.resources(f.input))).not.toContain(foreign.id);
    } finally {
      await f.close();
    }
  });
  it('reconciles a committed prompt after interruption before proposal status without repeating a delta', async () => {
    const f = await fixture();
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [saved] = await f.learning.list(f.input);
      const proposal = await f.repository.findById(saved.proposalIds[0]);
      await f.applier.apply(proposal!);
      expect((await f.repository.findById(proposal!.id))!.status).toBe('pending');
      expect((await f.apply.execute(proposal!.id)).applyResult.details.reconciled).toBe(true);
      const prompt = (await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt!;
      expect(prompt.split('Verify the observed result').length).toBe(2);
    } finally {
      await f.close();
    }
  });
  async function canonicalConversation(f: Awaited<ReturnType<typeof fixture>>) {
    const conversation = await f
      .db()
      .getRepository(ConversationEntity)
      .save({ title: 'Shared project conversation', kind: ConversationKind.AGENT, projectId: f.project.id });
    const message = await f
      .db()
      .getRepository(MessageEntity)
      .save({ conversationId: conversation.id, actorUserId: f.principal, role: MessageRole.USER, content: 'Verify the project work.' });
    const hash = createHash('sha256')
      .update(JSON.stringify({ conversationId: message.conversationId, messageId: message.id, role: message.role, content: message.content }))
      .digest('hex');
    await f
      .db()
      .getRepository(HistorySourceEntity)
      .update(f.source.id, { sourceKey: `message:${message.id}:${hash}`, hash });
    await f
      .db()
      .getRepository(CurationBatchEntity)
      .update(f.batchId, { sources: [{ id: f.source.id, hash, kind: 'conversation', observedAt: new Date().toISOString(), localDate: f.source.localDate }] });
    return { conversation, message };
  }
  it('routes canonical shared conversation feedback to PROJECT and exposes it to another project account', async () => {
    const f = await fixture(MemoryStoreScopeType.USER);
    try {
      await canonicalConversation(f);
      const catalog = await f.learning.resources({ ...f.input, sourceIds: [f.source.id] });
      expect(catalog.resources.some((resource) => resource.targetId === f.agent.id)).toBe(true);
      await f.learning.publish(randomUUID(), [f.signal]);
      const projectInput = { scopeType: MemoryStoreScopeType.PROJECT, projectId: f.project.id, expectedPrincipal: f.principal };
      const [signal] = await f.learning.list(projectInput);
      expect(signal.scope.id).toBe(f.project.id);
      expect(signal.extractionScope?.type).toBe('user');
      expect(await f.learning.list(f.input)).toEqual([]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [ready] = await f.learning.list(projectInput);
      expect(ready.state).toBe('proposed');
      expect((await f.repository.findById(ready.proposalIds[0]))?.projectId).toBe(f.project.id);
      await f.db().getRepository(UserSettingsEntity).update(f.principal, { activeAccountId: f.other });
      expect((await f.learning.list({ ...projectInput, expectedPrincipal: f.other }))[0]?.id).toBe(signal.id);
    } finally {
      await f.close();
    }
  });
  it('blocks shared feedback when the extraction USER engine is disabled before drain or apply', async () => {
    for (const beforeDrain of [true, false]) {
      const f = await fixture(MemoryStoreScopeType.USER);
      try {
        await canonicalConversation(f);
        await f.learning.publish(randomUUID(), [f.signal]);
        await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
        if (!beforeDrain) await f.learning.drain(f.batchId);
        const active = await f.engines().read(f.engineInput);
        await f
          .engines()
          .configure(f.engineInput, { expectedRevision: active.binding.revision, configuration: { ...active.binding.configuration, enabled: false } });
        const input = { scopeType: MemoryStoreScopeType.PROJECT, projectId: f.project.id, expectedPrincipal: f.principal };
        if (beforeDrain) {
          await f.learning.drain(f.batchId);
          const [failed] = await f.learning.list(input);
          expect(failed.errorCode).toBe('LEARNING_ENGINE_DISABLED');
          expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(0);
        } else {
          const [ready] = await f.learning.list(input);
          await expect(f.apply.execute(ready.proposalIds[0])).rejects.toThrow('LEARNING_ENGINE_DISABLED');
        }
        expect((await f.db().getRepository(AgentEntity).findOneByOrFail({ id: f.agent.id })).systemPrompt).toBe(f.agent.systemPrompt);
      } finally {
        await f.close();
      }
    }
  });
  it('marks the shared USER resource catalog incomplete when the private engine budget omits project resources', async () => {
    const f = await fixture(MemoryStoreScopeType.USER);
    try {
      await canonicalConversation(f);
      await f
        .db()
        .getRepository(AgentEntity)
        .update(f.agent.id, { systemPrompt: 'x'.repeat(20_000) });
      const read = f.engines().read.bind(f.engines());
      f.engines().read = async (input) => {
        const result = await read(input);
        return input.scope.type === MemoryStoreScopeType.USER ? { ...result, definition: { ...result.definition, name: 'u'.repeat(35_000) } } : result;
      };
      const catalog = await f.learning.resources({ ...f.input, sourceIds: [f.source.id] });
      expect(catalog.complete).toBe(false);
      expect(catalog.resources.some((resource) => resource.targetId === f.agent.id)).toBe(false);
    } finally {
      await f.close();
    }
  });
  it('refuses cross-project targets and changed canonical conversations without sharing arbitrary personal history', async () => {
    const f = await fixture(MemoryStoreScopeType.USER);
    try {
      const { message } = await canonicalConversation(f);
      const foreign = await f.db().getRepository(ProjectEntity).save({ name: 'Foreign project' });
      const foreignAgent = await f.db().getRepository(AgentEntity).save({ name: 'Foreign agent', scopeProjectId: foreign.id });
      await expect(f.learning.publish(randomUUID(), [{ ...f.signal, routes: [{ ...f.signal.routes[0], targetId: foreignAgent.id }] }])).rejects.toThrow(
        'LEARNING_PROJECT_TARGET_MISMATCH',
      );
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(MessageEntity).update(message.id, { content: 'Edited after capture' });
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [failed] = await f.learning.list({ scopeType: MemoryStoreScopeType.PROJECT, projectId: f.project.id, expectedPrincipal: f.principal });
      expect(failed.state).toBe('failed');
      expect(failed.errorCode).toBe('LEARNING_SHARED_CONVERSATION_CHANGED');
      expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(0);
    } finally {
      await f.close();
    }
  });
  it('keeps USER feedback private, uncertain diagnoses pending, dismiss CAS and active-account isolation', async () => {
    const f = await fixture(MemoryStoreScopeType.USER);
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [saved] = await f.learning.list(f.input);
      expect(saved.state).toBe('awaiting-resolution');
      expect(await f.db().getRepository(ImprovementProposalEntity).count()).toBe(0);
      await expect(f.learning.resolve({ ...f.input, id: saved.id, expectedState: 'failed', resolution: 'dismiss' })).rejects.toThrow('changed');
      expect((await f.learning.resolve({ ...f.input, id: saved.id, expectedState: 'awaiting-resolution', resolution: 'dismiss' })).state).toBe('no-op');
      await f.db().getRepository(UserSettingsEntity).update(f.principal, { activeAccountId: f.other });
      await expect(f.learning.list(f.input)).rejects.toThrow('account changed');
      expect(LearningSignalInputSchema.safeParse({ ...f.signal, principalId: f.other }).success).toBe(false);
      expect(LearningSignalInputSchema.safeParse({ ...f.signal, category: 'no-op' }).success).toBe(false);
    } finally {
      await f.close();
    }
  });
  it('refuses stale prompts, revoked sources and forged dependencies at direct application', async () => {
    const f = await fixture();
    try {
      await f.learning.publish(randomUUID(), [f.signal]);
      await f.db().getRepository(CurationBatchEntity).update(f.batchId, { state: 'completed' });
      await f.learning.drain(f.batchId);
      const [saved] = await f.learning.list(f.input);
      const proposal = await f.repository.findById(saved.proposalIds[0]);
      await f.db().getRepository(AgentEntity).update(f.agent.id, { systemPrompt: 'Concurrent user edit' });
      await expect(f.apply.execute(proposal!.id)).rejects.toThrow('changed since review');
      await f.db().getRepository(AgentEntity).update(f.agent.id, { systemPrompt: f.agent.systemPrompt });
      await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'deleted' });
      await expect(f.apply.execute(proposal!.id)).rejects.toThrow('Evidence revoked'.toLowerCase());
      await f.db().getRepository(HistorySourceEntity).update(f.source.id, { state: 'available' });
      proposal!.metadata!.dependentProposalIds = [randomUUID()];
      await expect(f.authorityService.assertAllowed(proposal!, true)).rejects.toThrow('dependencies changed');
      proposal!.metadata!.dependentProposalIds = [];
      proposal!.proposedChange = { systemPrompt: 'Forged replacement', expectedVersion: f.signal.routes[0].proposedChange.expectedVersion };
      await expect(f.authorityService.assertAllowed(proposal!, true)).rejects.toThrow('differs');
      expect((await f.repository.findById(proposal!.id))!.status).toBe('pending');
    } finally {
      await f.close();
    }
  });
});
