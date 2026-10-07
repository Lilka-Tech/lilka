import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { IMPROVEMENT_PROPOSAL_CREATOR, type ImprovementProposalCreator } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import type { CurationStageBindings } from '@/server/lilka/memories/domain/history.types';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { MEMORY_ENGINE_FIXTURE_VERSION } from './memory-engine-evaluation-fixtures';
import { MemoryEngineIsolatedEvaluatorService } from './memory-engine-isolated-evaluator.service';

@Injectable()
export class MemoryEngineEvolutionService {
  constructor(
    private readonly engines: MemoryEngineStoreService,
    private readonly access: MemoryEngineAccessService,
    private readonly evaluator: MemoryEngineIsolatedEvaluatorService,
    @Inject(IMPROVEMENT_PROPOSAL_CREATOR) private readonly proposals: ImprovementProposalCreator,
  ) {}

  private async authorize(input: ResolveMemoryStoreInput, mutation = false) {
    return this.access.resolve(
      {
        scopeType: input.scope.type,
        ...(input.scope.type === MemoryStoreScopeType.USER
          ? { expectedPrincipal: input.scope.id }
          : { projectId: input.scope.id, ...(input.principalId ? { expectedPrincipal: input.principalId } : {}) }),
      },
      mutation,
    );
  }

  async evaluate(input: ResolveMemoryStoreInput, draftId: string, options: { signal?: AbortSignal } = {}) {
    await this.authorize(input);
    const draft = await this.engines.readDraft(input, draftId);
    if (!draft) throw new BadRequestException('Engine draft not found');
    const active = await this.engines.read(input);
    const safeEvaluate = async (document: typeof draft.document, bindings?: CurationStageBindings): Promise<Record<string, unknown>> => {
      try {
        options.signal?.throwIfAborted();
        return await this.evaluator.evaluate(document, input.scope.type, input.scope.id, bindings, options.signal);
      } catch {
        return { passed: false, isolated: true, error: 'Configured model evaluation failed; check model availability and structured output' };
      }
    };
    const baseline = await safeEvaluate(active.revision.document, active.revision.executionBindings);
    options.signal?.throwIfAborted();
    const candidate = await safeEvaluate(draft.document, draft.executionBindings);
    options.signal?.throwIfAborted();
    await this.authorize(input);
    if ((await this.engines.read(input)).binding.revision !== active.binding.revision) throw new ConflictException('Engine changed during evaluation');
    return this.engines.createEvaluation(input, {
      draftId,
      draftDigest: draft.digest,
      draftRevision: draft.revision,
      fixtureVersion: MEMORY_ENGINE_FIXTURE_VERSION,
      passed: candidate.passed === true && Array.isArray(candidate.executorSnapshot),
      report: {
        baselineRevisionId: active.revision.id,
        baseline,
        candidate,
        isolated: true,
        acceptance: 'all-versioned-fixtures-pass',
        executorSnapshot: candidate.executorSnapshot,
        executorFingerprint: candidate.executorFingerprint,
      },
    });
  }

  async createRollbackDraft(input: ResolveMemoryStoreInput, revisionId: string) {
    await this.authorize(input);
    const revision = await this.engines.readRevision(input, revisionId);
    if (!revision) throw new BadRequestException('Previous engine revision does not belong to this scope');
    return this.engines.createDraft(input, {
      sourceRevisionId: revision.id,
      name: 'Restore previous engine configuration as reviewed draft',
      authorize: async () => {
        await this.authorize(input);
      },
    });
  }

  async proposeActivation(input: ResolveMemoryStoreInput, draftId: string, options: { title?: string; rationale?: string; source?: string } = {}) {
    await this.authorize(input);
    const draft = await this.engines.readDraft(input, draftId);
    if (!draft) throw new BadRequestException('Engine draft not found');
    const evaluation = (await this.engines.listEvaluations(input, draftId)).find(
      (entry) =>
        entry.passed && entry.fixtureVersion === MEMORY_ENGINE_FIXTURE_VERSION && entry.draftDigest === draft.digest && entry.draftRevision === draft.revision,
    );
    if (!evaluation) throw new ConflictException('Evaluate this exact draft successfully before proposing activation');
    const active = await this.engines.read(input);
    if (active.binding.revision !== draft.baseBindingRevision || active.revision.id !== draft.baseRevisionId)
      throw new ConflictException('Engine proposal base changed');
    return this.proposals.execute({
      targetType: ImprovementTargetType.MEMORY_ENGINE,
      targetId: draft.engineId,
      projectId: input.scope.type === MemoryStoreScopeType.PROJECT ? input.scope.id : null,
      targetName: active.definition.name,
      title: options.title ?? 'Activate evaluated memory engine revision',
      rationale: options.rationale ?? 'The isolated acceptance suite passed for this exact draft.',
      source: options.source ?? 'human',
      validationPlan: `Acceptance suite ${MEMORY_ENGINE_FIXTURE_VERSION}; evaluation ${evaluation.id}`,
      idempotencyKey: `memory-engine:${draft.id}:${draft.revision}:${evaluation.id}`,
      proposedChange: {
        draftId: draft.id,
        draftRevision: draft.revision,
        evaluationId: evaluation.id,
        expectedBindingRevision: draft.baseBindingRevision,
        baseRevisionId: draft.baseRevisionId,
      },
      metadata: {
        engineOwner: input.scope,
        evaluationId: evaluation.id,
        fixtureVersion: evaluation.fixtureVersion,
        evaluation: {
          passed: evaluation.passed,
          report: evaluation.report,
          draftDigest: evaluation.draftDigest,
          draftRevision: evaluation.draftRevision,
          fixtureVersion: evaluation.fixtureVersion,
        },
      },
    });
  }

  async apply(proposal: ImprovementProposalEntity) {
    const owner = proposal.metadata?.engineOwner as { type?: MemoryStoreScopeType; id?: string } | undefined;
    if (!owner?.type || !owner.id) throw new BadRequestException('Engine proposal owner missing');
    const input = await this.access.resolve(
      { scopeType: owner.type, ...(owner.type === MemoryStoreScopeType.USER ? { expectedPrincipal: owner.id } : { projectId: owner.id }) },
      true,
    );
    const change = proposal.proposedChange ?? {};
    if (
      typeof change.draftId !== 'string' ||
      typeof change.evaluationId !== 'string' ||
      typeof change.draftRevision !== 'number' ||
      typeof change.expectedBindingRevision !== 'number'
    )
      throw new BadRequestException('Invalid evaluated engine proposal');
    const evaluation = await this.engines.readEvaluation(input, change.evaluationId);
    if (!evaluation || evaluation.fixtureVersion !== MEMORY_ENGINE_FIXTURE_VERSION) throw new ConflictException('Engine acceptance suite changed; reevaluate');
    const draft = await this.engines.readDraft(input, change.draftId);
    if (
      !draft ||
      draft.engineId !== proposal.targetId ||
      draft.baseBindingRevision !== change.expectedBindingRevision ||
      draft.baseRevisionId !== change.baseRevisionId
    )
      throw new ConflictException('Engine proposal revision or owner changed');
    if (!Array.isArray(evaluation.report.executorSnapshot) || typeof evaluation.report.executorFingerprint !== 'string')
      throw new ConflictException('Complete evaluated executor snapshot required');
    if (draft.state !== 'published') {
      const captured = await this.evaluator.capture(draft.document, input.scope.type, input.scope.id, draft.executionBindings);
      if (captured.fingerprint !== evaluation.report.executorFingerprint) throw new ConflictException('Engine executor changed after evaluation; reevaluate');
    }
    const revision = await this.engines.publishDraft(input, {
      draftId: change.draftId,
      evaluationId: change.evaluationId,
      expectedRevision: change.draftRevision,
      authorize: async () => {
        await this.authorize(input, true);
      },
    });
    await this.authorize(input, true);
    const effective = await this.engines.activate(input, {
      engineId: revision.engineId,
      revisionId: revision.id,
      evaluationId: change.evaluationId,
      expectedBindingRevision: change.expectedBindingRevision,
      requestKey: `improvement:${proposal.id}`,
      authorize: async () => {
        await this.authorize(input, true);
      },
    });
    return {
      targetType: ImprovementTargetType.MEMORY_ENGINE,
      targetId: revision.engineId,
      summary: 'Activated evaluated memory engine revision',
      details: { revisionId: effective.revision.id, bindingRevision: effective.binding.revision, evaluationId: change.evaluationId },
    };
  }
}
