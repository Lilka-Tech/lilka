import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { createOpenAI } from '@ai-sdk/openai';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { EvalProposalEntity } from '@/server/lilka/evals/domain/entities/eval-proposal.entity';
import { EvalProposalRepository } from '@/server/lilka/evals/domain/repositories/eval-proposal.repository';
import { MEMORY_ENGINE_FIXTURES } from '@/server/lilka/evals/domain/services/memory-engine-evaluation-fixtures';
import { MemoryEngineEvolutionService } from '@/server/lilka/evals/domain/services/memory-engine-evolution.service';
import { MemoryEngineIsolatedEvaluatorService } from '@/server/lilka/evals/domain/services/memory-engine-isolated-evaluator.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/evals/domain/services/memory-engine-proposal-authority.service';
import { ApplyEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/apply-eval-proposal.use-case';
import { CreateEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/create-eval-proposal.use-case';
import { QueryEvalProposalByIdUseCase } from '@/server/lilka/evals/domain/use-cases/query-eval-proposal-by-id.use-case';
import { QueryEvalProposalsUseCase } from '@/server/lilka/evals/domain/use-cases/query-eval-proposals.use-case';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { CurationStageBindingsSchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { defaultMemoryEngineDocument } from '@/server/lilka/memories/domain/services/memory-engine-default-document';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { memoryDigest } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';
import { acceptanceCandidates } from '../../../../shared/memory-engine-acceptance-candidates';

describe('Memory engine default upgrade', () => {
  it('offers a versioned default upgrade to existing scopes without mutating legacy or customized bindings', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const store = new MemoryEngineStoreService(db);
      const project = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'Reviewed project' });
      const agency = await db
        .getRepository(AgencyEntity)
        .save({ name: 'Reviewed extraction executor', description: 'Owned extraction', projectId: project.id });
      const oldTarget = { backend: MemoryBackendKind.OPERATIONAL, project, scope: { type: MemoryStoreScopeType.PROJECT, id: project.id } };
      const existing = await store.read(oldTarget);
      const oldDocument = structuredClone(existing.revision.document);
      oldDocument.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = agency.id;
      oldDocument.stages.find((stage) => stage.kind === 'extraction')!.modelRef = null;
      oldDocument.stages.find((stage) => stage.kind === 'extraction')!.prompt = 'Legacy reviewed extraction instructions';
      const oldRevision = {
        ...existing.revision,
        id: 'system:project:v1',
        number: 1,
        document: oldDocument,
        digest: memoryDigest(JSON.stringify(oldDocument)),
      };
      await db.query('DELETE FROM memory_engine_revisions WHERE id=?', ['system:project:v2']);
      await db.query('INSERT INTO memory_engine_revisions VALUES (?,?,?,?)', [oldRevision.id, oldRevision.engineId, 1, JSON.stringify(oldRevision)]);
      const oldBinding = { ...existing.binding, revisionId: oldRevision.id };
      await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(oldBinding), oldBinding.scope]);
      const oldPayload = JSON.stringify(oldRevision);
      const oldBindingPayload = JSON.stringify(oldBinding);
      const revisions = await store.listRevisions(oldTarget);
      expect(revisions.some((revision) => revision.id === 'system:project:v2' && revision.number === 2)).toBe(true);
      expect((await store.read(oldTarget)).revision.document).toEqual(oldDocument);
      expect((await db.query('SELECT payload FROM memory_engine_revisions WHERE id=?', [oldRevision.id]))[0].payload).toBe(oldPayload);
      expect((await db.query('SELECT payload FROM memory_engine_bindings WHERE scope=?', [oldBinding.scope]))[0].payload).toBe(oldBindingPayload);
      const freshProject = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'New default project' });
      const freshTarget = { ...oldTarget, project: freshProject, scope: { ...oldTarget.scope, id: freshProject.id } };
      expect((await store.read(freshTarget)).revision.document).toEqual(defaultMemoryEngineDocument(MemoryStoreScopeType.PROJECT));
      const upgrade = await store.createDraft(oldTarget, { sourceRevisionId: 'system:project:v2' });
      const expectedUpgrade = defaultMemoryEngineDocument(MemoryStoreScopeType.PROJECT);
      expectedUpgrade.stages.find((stage) => stage.kind === 'extraction')!.options.agencyId = agency.id;
      expectedUpgrade.stages.find((stage) => stage.kind === 'extraction')!.modelRef = null;
      expect(upgrade.document).toEqual(expectedUpgrade);
      expect(upgrade.sourceRevisionId).toBe('system:project:v2');
      expect((await store.read(oldTarget)).binding).toEqual(oldBinding);
      const edited = structuredClone(upgrade.document);
      edited.stages.find((stage) => stage.kind === 'extraction')!.prompt = 'Project-reviewed custom evidence policy';
      await store.updateDraft(oldTarget, { draftId: upgrade.id, expectedRevision: upgrade.revision, document: edited });
      expect((await store.readDraft(oldTarget, upgrade.id))!.document).toEqual(edited);
      expect((await store.read(oldTarget)).revision.document).toEqual(oldDocument);
      const customization = { ...oldRevision, id: randomUUID(), engineId: upgrade.engineId, document: edited, digest: memoryDigest(JSON.stringify(edited)) };
      await db.query('INSERT INTO memory_engine_revisions VALUES (?,?,?,?)', [customization.id, customization.engineId, 1, JSON.stringify(customization)]);
      const customizedBinding = { ...oldBinding, engineId: upgrade.engineId, revisionId: customization.id, revision: 2 };
      await db.query('UPDATE memory_engine_bindings SET revision=?,payload=? WHERE scope=?', [2, JSON.stringify(customizedBinding), oldBinding.scope]);
      await store.listRevisions(oldTarget);
      expect((await store.read(oldTarget)).binding).toEqual(customizedBinding);
      expect((await store.read(oldTarget)).revision.document).toEqual(edited);
    } finally {
      await db.destroy();
    }
  });

  for (const scopeType of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT]) {
    it(`keeps ${scopeType} disabled settings and custom hooks intact during a replayable v2 upgrade`, async () => {
      const db = await createLilkaSqliteDataSource().initialize();
      try {
        const ownerId = randomUUID();
        const project =
          scopeType === MemoryStoreScopeType.PROJECT ? await db.getRepository(ProjectEntity).save({ id: ownerId, name: 'Existing upgrade owner' }) : undefined;
        const settings = scopeType === MemoryStoreScopeType.USER ? await db.getRepository(UserSettingsEntity).save({ activeAccountId: ownerId }) : null;
        const target = { backend: MemoryBackendKind.OPERATIONAL, project, scope: { type: scopeType, id: ownerId } };
        const hook = await db.getRepository(HookDefinitionEntity).save({
          ownerType: scopeType,
          ownerId,
          event: 'agent_message_after',
          resolution: 'override',
          enabled: false,
          order: 7,
          revision: 4,
          condition: null,
        });
        const hookBefore = await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: hook.id });
        const store = new MemoryEngineStoreService(db);
        const initial = await store.read(target);
        const disabled = await store.configure(target, {
          expectedRevision: initial.binding.revision,
          configuration: { enabled: false, maxCandidates: 9, maxCharacters: 17000 },
        });
        const oldDocument = structuredClone(initial.revision.document);
        const extraction = oldDocument.stages.find((stage) => stage.kind === 'extraction')!;
        extraction.options.agencyId = randomUUID();
        extraction.modelRef = randomUUID();
        extraction.prompt = 'Persisted owner-reviewed extraction prompt';
        const legacy = {
          ...initial.revision,
          id: `system:${scopeType}:v1`,
          number: 1,
          document: oldDocument,
          digest: memoryDigest(JSON.stringify(oldDocument)),
        };
        await db.query('INSERT INTO memory_engine_revisions VALUES (?,?,?,?)', [legacy.id, legacy.engineId, legacy.number, JSON.stringify(legacy)]);
        const binding = { ...disabled.binding, revisionId: legacy.id };
        await db.query('UPDATE memory_engine_bindings SET payload=? WHERE scope=?', [JSON.stringify(binding), binding.scope]);
        const templateBefore = await store.readRevision(target, `system:${scopeType}:v2`);
        const draft = await store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2`, requestKey: 'reviewed-default-upgrade' });
        const replay = await store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2`, requestKey: 'reviewed-default-upgrade' });
        expect(replay).toEqual(draft);
        expect((await store.listDrafts(target)).length).toBe(1);
        const nextExtraction = draft.document.stages.find((stage) => stage.kind === 'extraction')!;
        expect(nextExtraction.options.agencyId).toBe(extraction.options.agencyId);
        expect(nextExtraction.modelRef).toBe(extraction.modelRef);
        expect(nextExtraction.prompt).toBe(templateBefore!.document.stages.find((stage) => stage.kind === 'extraction')!.prompt);
        expect(draft.baseBindingRevision).toBe(binding.revision);
        expect(draft.baseRevisionId).toBe(legacy.id);
        expect((await store.read(target)).binding).toEqual(binding);
        expect((await store.read(target)).revision.document).toEqual(oldDocument);
        expect(await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: hook.id })).toEqual(hookBefore);
        expect(await store.readRevision(target, `system:${scopeType}:v2`)).toEqual(templateBefore);
        const foreignType = scopeType === MemoryStoreScopeType.USER ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER;
        await expect(store.createDraft(target, { sourceRevisionId: `system:${foreignType}:v2` })).rejects.toThrow('another scope');
        await expect(store.createDraft(target, { sourceRevisionId: legacy.id, requestKey: 'reviewed-default-upgrade' })).rejects.toThrow('request key changed');
        const explicit = structuredClone(draft.document);
        explicit.stages.find((stage) => stage.kind === 'extraction')!.modelRef = null;
        explicit.stages.find((stage) => stage.kind === 'extraction')!.prompt = 'Explicit reviewed ACP-only instructions';
        const custom = await store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2`, document: explicit });
        expect(custom.document).toEqual(explicit);
        expect((await store.read(target)).binding).toEqual(binding);
        if (scopeType === MemoryStoreScopeType.USER) {
          await db.getRepository(UserSettingsEntity).update(settings!.id, { activeAccountId: randomUUID() });
          await expect(store.createDraft(target, { sourceRevisionId: `system:${scopeType}:v2` })).rejects.toThrow('account changed');
          expect((await store.listDrafts(target)).length).toBe(2);
        }
      } finally {
        await db.destroy();
      }
    });
  }
});

describe('Memory engine evolution through Harness Improvements', () => {
  it('keeps USER proposals private, uses current approval preference and blocks stale evaluations/base revisions', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const accountA = randomUUID();
      const accountB = randomUUID();
      let account = accountA;
      let automatic = false;
      const access = new MemoryEngineAccessService(
        { execute: async () => ({ id: accountA, activeAccountId: account }) } as never,
        db.getRepository(ProjectEntity),
        db.getRepository(TaskEntity),
      );
      const engines = new MemoryEngineStoreService(db);
      const authority = new MemoryEngineProposalAuthorityService(access);
      const repository = new EvalProposalRepository(db.getRepository(EvalProposalEntity));
      const query = new QueryEvalProposalByIdUseCase(repository, authority);
      let evolution: MemoryEngineEvolutionService;
      const apply = new ApplyEvalProposalUseCase(
        query,
        repository,
        { apply: (proposal: EvalProposalEntity) => evolution.apply(proposal) } as never,
        { get: () => undefined } as never,
        db,
      );
      const create = new CreateEvalProposalUseCase(
        repository,
        undefined,
        { execute: async () => ({ autoApplyEvalPolicy: automatic ? AutoApplyEvalPolicy.ALWAYS : AutoApplyEvalPolicy.OFF }) } as never,
        apply,
        {
          canAutoApply: async () => true,
          canAutoApplyWithPolicy: async (input: { policy: AutoApplyEvalPolicy }) => input.policy !== AutoApplyEvalPolicy.OFF,
        } as never,
        undefined,
        undefined,
        authority,
      );
      const bindings = CurationStageBindingsSchema.parse([
        {
          stepId: randomUUID(),
          agencyId: '00000000-0000-4000-8000-000000000101',
          stage: 'operational',
          agentId: randomUUID(),
          modelId: randomUUID(),
          systemPrompt: 'Controlled test snapshot',
          description: 'Extract verified learning',
          modelSnapshot: { providerId: randomUUID(), name: 'controlled', supportsTools: true, supportsStreaming: true, interactionKind: 'generative' },
          allowedNextStepIds: [],
        },
      ]);
      let liveChanged = false;
      const fingerprint = createHash('sha256').update(JSON.stringify(bindings)).digest('hex');
      const evaluator = {
        capture: async () => ({ bindings, fingerprint: liveChanged ? 'changed' : fingerprint }),
        evaluate: async () => ({
          passed: true,
          isolated: true,
          executorSnapshot: bindings,
          executorFingerprint: fingerprint,
          cases: [{ id: 'controlled-fixture', passed: true }],
        }),
      };
      evolution = new MemoryEngineEvolutionService(engines, access, evaluator as never, create);
      const target = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: accountA } };
      const original = await engines.read(target);
      const draft = await engines.createDraft(target, {});
      await expect(evolution.proposeActivation(target, draft.id)).rejects.toThrow('Evaluate');
      await evolution.evaluate(target, draft.id);
      const proposal = await evolution.proposeActivation(target, draft.id);
      expect(proposal.status).toBe('pending');
      expect((await engines.read(target)).revision.id).toBe(original.revision.id);
      liveChanged = true;
      await expect(apply.execute(proposal.id)).rejects.toThrow('executor changed');
      liveChanged = false;
      account = accountB;
      expect(await new QueryEvalProposalsUseCase(repository, authority).execute()).toEqual([]);
      await expect(query.execute(proposal.id)).rejects.toThrow('account changed');
      await expect(apply.execute(proposal.id)).rejects.toThrow('account changed');
      account = accountA;
      await engines.updateDraft(target, {
        draftId: draft.id,
        expectedRevision: draft.revision,
        document: { ...draft.document, retrieval: { ...draft.document.retrieval, maxResults: 4 } },
      });
      await expect(apply.execute(proposal.id)).rejects.toThrow();
      await evolution.evaluate(target, draft.id);
      automatic = true;
      const accepted = await evolution.proposeActivation(target, draft.id);
      expect(accepted.status).toBe('applied');
      expect((await engines.read(target)).revision.document.retrieval.maxResults).toBe(4);
      expect((await engines.read(target)).binding.revision).toBe(original.binding.revision + 1);
      const revisionAfter = (await engines.read(target)).binding.revision;
      await evolution.apply(accepted);
      expect((await engines.read(target)).binding.revision).toBe(revisionAfter);
      const next = await engines.createDraft(target, {});
      await evolution.evaluate(target, next.id);
      automatic = false;
      const pending = await evolution.proposeActivation(target, next.id);
      const current = await engines.read(target);
      await engines.configure(target, { expectedRevision: current.binding.revision, configuration: { ...current.binding.configuration, maxCandidates: 10 } });
      await expect(apply.execute(pending.id)).rejects.toThrow('changed');
      const rollback = await evolution.createRollbackDraft(target, original.revision.id);
      await evolution.evaluate(target, rollback.id);
      const rollbackProposal = await evolution.proposeActivation(target, rollback.id);
      expect(rollbackProposal.status).toBe('pending');
      await apply.execute(rollbackProposal.id);
      expect((await engines.read(target)).revision.document.retrieval.maxResults).toBe(original.revision.document.retrieval.maxResults);
    } finally {
      await db.destroy();
    }
  });

  it('allows a shared-project member to suggest a draft while enforcing activation authority in the server', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const owner = randomUUID();
      const member = randomUUID();
      const project = await db.getRepository(ProjectEntity).save({ name: 'Shared project', remoteId: randomUUID(), ownerId: owner });
      const access = new MemoryEngineAccessService(
        { execute: async () => ({ id: member, activeAccountId: member }) } as never,
        db.getRepository(ProjectEntity),
        db.getRepository(TaskEntity),
      );
      const input = { scopeType: MemoryStoreScopeType.PROJECT, projectId: project.id, expectedPrincipal: member };
      expect((await access.resolve(input, 'suggest')).scope.id).toBe(project.id);
      await expect(access.resolve(input, true)).rejects.toThrow('owner');
      await expect(access.resolve({ ...input, expectedPrincipal: owner }, 'suggest')).rejects.toThrow('account changed');
    } finally {
      await db.destroy();
    }
  });
});

describe('Memory engine isolated evaluation', () => {
  it('executes isolated evaluation through the actual AI SDK transport with synthetic fixtures and no tools', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    let calls = 0;
    let corruptClaim = false;
    let malformedOperational = false;
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(request) {
        calls++;
        const payload = (await request.json()) as { tools?: unknown; messages: Array<{ role: string; content: string }> };
        expect(payload.tools).toBeUndefined();
        const input = JSON.parse(payload.messages.find((message) => message.role === 'user')!.content) as { scope: string; fixtures: Array<{ id: string }> };
        const results = input.fixtures.map(({ id }) => {
          const fixture = MEMORY_ENGINE_FIXTURES.find((entry) => entry.id === id)!;
          const candidates = acceptanceCandidates(fixture);
          if (corruptClaim && id === 'correction') {
            candidates[0].claims[0].text = 'Invented unsupported pineapple fact.';
            if ('body' in candidates[0].operation) candidates[0].operation.body = candidates[0].claims[0].text;
          }
          return { fixtureId: id, candidates };
        });
        return Response.json({
          id: 'synthetic',
          object: 'chat.completion',
          created: 1,
          model: 'synthetic',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: payload.messages.some((message) => message.content.includes('Isolated stage: classify'))
                  ? 'Classified synthetic evidence with no new facts.'
                  : malformedOperational && payload.messages.some((message) => message.content.includes('Isolated stage: operational'))
                    ? 'invalid operational JSON'
                    : JSON.stringify({ results }),
              },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
        });
      },
    });
    try {
      const provider = await db
        .getRepository(ProviderEntity)
        .save({ name: 'openai', apiKey: 'synthetic-local-only', baseUrl: `http://127.0.0.1:${server.port}/v1` });
      const model = await db.getRepository(ModelEntity).save({ name: 'synthetic', provider, interactionKind: 'generative' });
      const engines = new MemoryEngineStoreService(db);
      const target = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: '00000000-0000-4000-8000-000000000100' } };
      const scopedTarget = { ...target, project: { id: target.scope.id } };
      const active = await engines.read(scopedTarget);
      const document = structuredClone(active.revision.document);
      const stage = document.stages.find((entry) => entry.kind === 'extraction')!;
      stage.modelRef = model.id;
      const project = await db.getRepository(ProjectEntity).save({ id: target.scope.id as never, name: 'Synthetic evaluation project' });
      const agency = await db
        .getRepository(AgencyEntity)
        .save({ name: 'Synthetic extraction', description: 'Controlled linear fixture', projectId: project.id });
      const agent = await db
        .getRepository(AgentEntity)
        .save({ name: 'Synthetic evaluator', systemPrompt: 'Extract only authorized supported learning.', model });
      const final = await db.getRepository(StepEntity).save({ name: 'Final', agencyId: agency.id, stepKind: 'final', allowedNextStepIds: [] });
      await db.getRepository(StepEntity).save({ name: 'Fail', agencyId: agency.id, stepKind: 'fail', allowedNextStepIds: [] });
      const summary = await db
        .getRepository(StepEntity)
        .save({ name: 'Summary', agencyId: agency.id, agentId: agent.id, curationStage: 'summary', allowedNextStepIds: [final.id] });
      const step = await db
        .getRepository(StepEntity)
        .save({ name: 'Extract candidates', agencyId: agency.id, agentId: agent.id, curationStage: 'operational', allowedNextStepIds: [summary.id] });
      const classify = await db
        .getRepository(StepEntity)
        .save({ name: 'Classify', agencyId: agency.id, agentId: agent.id, curationStage: 'classify', allowedNextStepIds: [step.id] });
      await db.getRepository(AgencyEntity).update(agency.id, { entryStepId: classify.id });
      stage.options.agencyId = agency.id;
      const evaluator = new MemoryEngineIsolatedEvaluatorService(
        db,
        {
          getModelInstanceAsync: async () => createOpenAI({ apiKey: 'synthetic-local-only', baseURL: provider.baseUrl }).chat(model.name),
        } as never,
        { get: () => new HistoryCurationService(db, {} as never, {} as never, {} as never, {} as never) } as never,
      );
      await evaluator.capture(document, 'project', project.id);
      const report = await evaluator.evaluate(document, 'project', project.id);
      expect(report.passed).toBe(true);
      expect(report.isolated).toBe(true);
      expect(report.inputTokens).toBe(30);
      expect(report.outputTokens).toBe(60);
      expect(calls).toBe(3);
      expect((report.evaluatedSteps as unknown[]).length).toBe(3);
      expect((await engines.read(scopedTarget)).revision.id).toBe(active.revision.id);
      corruptClaim = true;
      const bad = await evaluator.evaluate(document, 'project', project.id);
      expect(bad.passed).toBe(false);
      expect((bad.cases as Array<{ id: string; semanticMatch: boolean }>).find((row) => row.id === 'correction')!.semanticMatch).toBe(false);
      malformedOperational = true;
      const beforeMalformed = calls;
      await expect(evaluator.evaluate(document, 'project', project.id)).rejects.toThrow();
      expect(calls - beforeMalformed).toBe(2);
      document.stages.find((entry) => entry.kind === 'extraction')!.options.agencyId = '00000000-0000-4000-8000-000000000999';
      const unavailable = await evaluator.evaluate(document, 'project', project.id);
      expect(unavailable.passed).toBe(false);
      expect(calls).toBe(8);
    } finally {
      server.stop(true);
      await db.destroy();
    }
  });
});
