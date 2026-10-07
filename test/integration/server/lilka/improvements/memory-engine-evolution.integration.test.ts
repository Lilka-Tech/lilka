import { createHash } from 'node:crypto';
import { CurationStageBindingsSchema } from '@/server/lilka/memories/domain/history.types';
import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { ImprovementProposalRepository } from '@/server/lilka/improvements/domain/repositories/improvement-proposal.repository';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { MemoryEngineProposalAuthorityService } from '@/server/lilka/improvements/domain/services/memory-engine-proposal-authority.service';
import { ApplyImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/apply-improvement-proposal.use-case';
import { CreateImprovementProposalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case';
import { QueryImprovementProposalByIdUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposal-by-id.use-case';
import { QueryImprovementProposalsUseCase } from '@/server/lilka/improvements/domain/use-cases/query-improvement-proposals.use-case';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

describe('memory engine evolves through existing Harness Improvements', () => {
  it('keeps USER proposals private, uses current approval preference and blocks stale evaluations/base revisions', async () => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const accountA = randomUUID(),
        accountB = randomUUID();
      let account = accountA,
        automatic = false;
      const access = new MemoryEngineAccessService(
        { execute: async () => ({ id: accountA, activeAccountId: account }) } as never,
        db.getRepository(ProjectEntity),
        db.getRepository(TaskEntity),
      );
      const engines = new MemoryEngineStoreService(db);
      const authority = new MemoryEngineProposalAuthorityService(access);
      const repository = new ImprovementProposalRepository(db.getRepository(ImprovementProposalEntity));
      const query = new QueryImprovementProposalByIdUseCase(repository, authority);
      let evolution: MemoryEngineEvolutionService;
      const apply = new ApplyImprovementProposalUseCase(
        query,
        repository,
        { apply: (proposal: ImprovementProposalEntity) => evolution.apply(proposal) } as never,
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
      expect(await new QueryImprovementProposalsUseCase(repository, authority).execute()).toEqual([]);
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
      // Applying an uncertain result again reconciles the engine activation key.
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
      const owner = randomUUID(),
        member = randomUUID();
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
