import { createHash } from 'node:crypto';
import { ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { LearningSignalSchema } from '../learning-signal.types';
import type { ImprovementProposalCreateData } from '../repositories/improvement-proposal.repository';
import { assertSharedProjectTargets, sharedConversationProject } from './learning-shared-conversation-scope';

@Injectable()
export class MemoryEngineProposalAuthorityService {
  constructor(
    private readonly access: MemoryEngineAccessService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async assertAllowed(proposal: ImprovementProposalCreateData, mutation = false): Promise<void> {
    if (proposal.metadata?.compensationEffectId) await this.assertCompensation(proposal);
    if (proposal.targetType !== ImprovementTargetType.MEMORY_ENGINE) {
      if (proposal.projectId)
        await this.access.resolve({ scopeType: MemoryStoreScopeType.PROJECT, projectId: proposal.projectId }, mutation ? true : 'suggest');
      else if (proposal.targetType === ImprovementTargetType.MEMORY && (proposal.metadata?.memoryOwner as { type?: string } | undefined)?.type === 'user') {
        const owner = proposal.metadata?.memoryOwner as { id?: string };
        if (!owner.id) throw new ForbiddenException('Private memory owner missing');
        await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: owner.id });
      } else if (mutation) throw new ForbiddenException('Project-owned improvement target required');
      const privatePrincipal = proposal.metadata?.learningPrincipalId;
      if (privatePrincipal && !proposal.projectId)
        await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: String(privatePrincipal) });
      if (mutation) await this.assertLearningApplication(proposal);
      return;
    }
    if (mutation) await this.assertLearningApplication(proposal);
    const owner = proposal.metadata?.engineOwner;
    if (!owner || typeof owner !== 'object') throw new ForbiddenException('Engine proposal has no verified owner');
    const value = owner as Record<string, unknown>;
    if ((value.type !== MemoryStoreScopeType.USER && value.type !== MemoryStoreScopeType.PROJECT) || typeof value.id !== 'string')
      throw new ForbiddenException('Invalid engine proposal owner');
    const target = await this.access.resolve(
      {
        scopeType: value.type,
        ...(value.type === MemoryStoreScopeType.USER ? { expectedPrincipal: value.id } : { projectId: value.id }),
      },
      mutation,
    );
    if (target.scope.id !== value.id || (value.type === MemoryStoreScopeType.PROJECT ? proposal.projectId !== value.id : !!proposal.projectId))
      throw new ForbiddenException('Engine proposal scope differs from its owner');
  }

  private async assertCompensation(proposal: ImprovementProposalCreateData) {
    if (!this.database || proposal.source !== 'compensation') throw new ForbiddenException('Compensation authority unavailable');
    const [row] = await this.database.query('SELECT payload FROM improvement_effect_snapshots WHERE id=?', [proposal.metadata?.compensationEffectId]);
    if (!row) throw new ForbiddenException('Compensation snapshot unavailable');
    const effect = JSON.parse(row.payload);
    const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const expectedChange = {
      action: 'compensate',
      effectId: proposal.metadata?.compensationEffectId,
      expectedVersion: digest(effect.after),
      reviewedDiff: { before: effect.after, after: effect.before },
    };
    if (
      effect.state !== 'completed' ||
      effect.targetType !== proposal.targetType ||
      effect.targetId !== proposal.targetId ||
      (effect.owner.type === 'project'
        ? effect.owner.id !== proposal.projectId
        : !!proposal.projectId || effect.owner.id !== (proposal.metadata?.memoryOwner as { id?: string } | undefined)?.id) ||
      digest(expectedChange) !== digest(proposal.proposedChange)
    )
      throw new ForbiddenException('Compensation differs from reviewed effect');
    await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: effect.principalId });
  }

  private async assertLearningApplication(proposal: ImprovementProposalCreateData) {
    const metadata = proposal.metadata;
    if (!metadata?.learningSignalId) return;
    if (!this.database || typeof metadata.learningPrincipalId !== 'string') throw new ForbiddenException('Learning provenance unavailable');
    await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: metadata.learningPrincipalId });
    const [row] = await this.database.query('SELECT payload FROM learning_signals WHERE id=?', [metadata.learningSignalId]);
    if (!row) throw new ForbiddenException('Learning signal unavailable');
    const signal = LearningSignalSchema.parse(JSON.parse(row.payload));
    if (
      signal.principalId !== metadata.learningPrincipalId ||
      (signal.scope.type === 'project'
        ? signal.scope.id !== proposal.projectId
        : !!proposal.projectId || ![ImprovementTargetType.MEMORY_ENGINE, ImprovementTargetType.MEMORY].includes(proposal.targetType)) ||
      signal.state !== 'proposed'
    )
      throw new ForbiddenException('Learning signal scope or checkpoint changed');
    if (signal.sharedConversationProjectId) {
      if (
        signal.scope.type !== 'project' ||
        signal.scope.id !== signal.sharedConversationProjectId ||
        (await sharedConversationProject(this.database.manager, signal.principalId, signal.input.sourceIds)) !== signal.scope.id
      )
        throw new ForbiddenException('LEARNING_SHARED_CONVERSATION_CHANGED');
      await assertSharedProjectTargets(this.database.manager, signal.input, signal.scope.id);
    }
    const [binding] = await this.database.query('SELECT payload FROM memory_engine_bindings WHERE scope=?', [`${signal.scope.type}:${signal.scope.id}`]);
    if (!binding || !JSON.parse(binding.payload).configuration.enabled) throw new ForbiddenException('LEARNING_ENGINE_DISABLED');
    if (signal.extractionScope) {
      const [extractionBinding] = await this.database.query('SELECT payload FROM memory_engine_bindings WHERE scope=?', [
        `${signal.extractionScope.type}:${signal.extractionScope.id}`,
      ]);
      if (!extractionBinding || !JSON.parse(extractionBinding.payload).configuration.enabled) throw new ForbiddenException('LEARNING_ENGINE_DISABLED');
    }
    const storedProposalId = 'id' in proposal ? String(proposal.id) : null;
    const routeIndex = storedProposalId ? signal.proposalIds.indexOf(storedProposalId) : -1;
    const route = signal.input.routes[routeIndex];
    const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    if (
      !route ||
      route.targetType !== proposal.targetType ||
      (signal.preparedRoutes?.[String(routeIndex)]?.targetId ?? route.targetId) !== (proposal.targetId ?? null) ||
      digest(signal.preparedRoutes?.[String(routeIndex)]?.proposedChange ?? route.proposedChange) !== digest(proposal.proposedChange)
    )
      throw new ForbiddenException('Learning proposal differs from its server-bound route');
    const expectedDependencies = route.dependsOn.map((index) => signal.proposalIds[index]);
    if (digest(expectedDependencies) !== digest(metadata.dependentProposalIds ?? [])) throw new ForbiddenException('Learning dependencies changed');
    for (const [id, hash] of Object.entries(signal.sourceHashes)) {
      const source = await this.database.getRepository(HistorySourceEntity).findOneBy({ id, principalId: signal.principalId, state: 'available' });
      if (!source || source.hash !== hash || (signal.scope.type === 'project' && source.projectId !== signal.scope.id))
        throw new ForbiddenException('Learning evidence revoked');
    }
    const dependencies = metadata.dependentProposalIds;
    if (dependencies !== undefined && !Array.isArray(dependencies)) throw new ForbiddenException('Invalid learning dependencies');
    for (const id of (dependencies ?? []) as string[]) {
      if (typeof id !== 'string') throw new ForbiddenException('Missing learning dependency');
      const dependency = await this.database.getRepository(ImprovementProposalEntity).findOneBy({ id });
      if (
        !dependency ||
        dependency.projectId !== proposal.projectId ||
        dependency.metadata?.learningSignalId !== metadata.learningSignalId ||
        dependency.status !== ImprovementProposalStatus.APPLIED
      )
        throw new ForbiddenException('Learning dependency has not been applied');
    }
  }

  /** Rejection changes review state, but must not require applied dependencies or live evidence. */
  async assertReviewAllowed(proposal: ImprovementProposalCreateData): Promise<void> {
    await this.assertAllowed(proposal);
    if (proposal.projectId) await this.access.resolve({ scopeType: MemoryStoreScopeType.PROJECT, projectId: proposal.projectId }, true);
  }

  async visible(proposal: ImprovementProposalCreateData): Promise<boolean> {
    try {
      await this.assertAllowed(proposal);
      return true;
    } catch {
      return false;
    }
  }
}
