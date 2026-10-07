import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { IMPROVEMENT_PROPOSAL_CREATOR, type ImprovementProposalCreator } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { MemoryCandidate } from '../memory-candidate.types';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryCandidateService } from './memory-candidate.service';
import { MemoryDomainService } from './memory-domain.service';
import { MemoryEngineAccessService } from './memory-engine-access.service';
import { NativeMemoryStoreService } from './native-memory-store.service';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';

export const memorySkillVersion = skillPackageVersion;
@Injectable()
export class MemorySkillPromotionService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly candidates: MemoryCandidateService,
    private readonly domains: MemoryDomainService,
    private readonly store: NativeMemoryStoreService,
    private readonly modules: ModuleRef,
    private readonly access: MemoryEngineAccessService,
  ) {}
  async propose(input: ResolveMemoryStoreInput, candidate: MemoryCandidate) {
    const value = candidate.input;
    if (!value || value.operation.type !== 'propose-improvement' || input.scope.type !== MemoryStoreScopeType.PROJECT)
      throw new Error('Promotion requires a project procedure candidate');
    await this.domains.assertLinks(input, value.domainId, [value.operation.skillId]);
    await this.candidates.assertSources(this.db.manager, candidate);
    const skill = await this.db.getRepository(SkillEntity).findOneByOrFail({ id: value.operation.skillId });
    const files = await this.db.getRepository(SkillFileEntity).find({ where: { skill: { id: skill.id } } });
    const proposedFiles = files.filter((file) => file.path !== 'SKILL.md').map((file) => ({ path: file.path, content: file.content }));
    // Memory claims remain factual. Specialized synthesis can later turn this
    // evidenced addition into a richer procedure, without erasing prior work.
    const previousMarkdown = files.find((file) => file.path === 'SKILL.md')?.content;
    if (!previousMarkdown?.trim()) throw new Error('Existing skill has no procedure to preserve');
    proposedFiles.unshift({ path: 'SKILL.md', content: `${previousMarkdown.trimEnd()}\n\n## Supported learning\n\n${value.operation.content}\n` });
    const prior = await this.db.getRepository(ImprovementProposalEntity).findOneBy({ idempotencyKey: `memory-skill:${candidate.id}` });
    if (prior) return prior;
    return this.modules.get<ImprovementProposalCreator>(IMPROVEMENT_PROPOSAL_CREATOR, { strict: false }).execute({
      targetType: ImprovementTargetType.SKILL,
      targetId: skill.id,
      projectId: input.scope.id,
      targetName: skill.name,
      title: `Promote procedure: ${value.claims[0]?.text.slice(0, 250) ?? 'Project procedure'}`,
      rationale: value.reason,
      validationPlan: value.operation.validationPlan,
      source: 'memory-engine',
      idempotencyKey: `memory-skill:${candidate.id}`,
      proposedChange: {
        action: 'update',
        files: proposedFiles,
        memoryPromotion: {
          candidateId: candidate.id,
          sourceIds: candidate.sourceIds,
          principalId: candidate.principalId,
          domainId: value.domainId,
          baseSkillVersion: memorySkillVersion(skill, files),
        },
      },
      metadata: { memoryCandidateId: candidate.id, engineRunId: candidate.runId },
    });
  }
  /** Invoked by the existing improvement applier before any skill write. */
  async validatePromotion(proposal: ImprovementProposalEntity, change: Record<string, unknown>) {
    if (!change.memoryPromotion) return null;
    const promotion = change.memoryPromotion as Record<string, unknown>;
    if (!proposal.projectId || !proposal.targetId || typeof promotion.candidateId !== 'string') throw new Error('Invalid project memory promotion');
    const current = await this.db.getRepository(UserSettingsEntity).findOneByOrFail({});
    const currentPrincipal = resolvePrivateMemoryPrincipal(current);
    const input = await this.access.resolve(
      { scopeType: MemoryStoreScopeType.PROJECT, projectId: proposal.projectId, expectedPrincipal: currentPrincipal },
      true,
    );
    const candidate = await this.candidates.get(input, promotion.candidateId);
    if (
      !candidate?.input ||
      candidate.state === 'discarded' ||
      candidate.input.operation.type !== 'propose-improvement' ||
      candidate.input.operation.skillId !== proposal.targetId ||
      candidate.principalId !== promotion.principalId ||
      JSON.stringify(candidate.sourceIds) !== JSON.stringify(promotion.sourceIds)
    )
      throw new Error('Promotion provenance changed');
    await this.candidates.assertSources(this.db.manager, candidate, currentPrincipal);
    await this.domains.assertLinks(input, candidate.input.domainId, [proposal.targetId]);
    const skill = await this.db.getRepository(SkillEntity).findOneByOrFail({ id: proposal.targetId });
    const files = await this.db.getRepository(SkillFileEntity).find({ where: { skill: { id: skill.id } } });
    const baseVersion = memorySkillVersion(skill, files);
    const proposed = Array.isArray(change.files) ? (change.files as Array<{ path: string; content: string }>) : [];
    const desired =
      proposed.length > 0 &&
      proposed.length === files.length &&
      proposed.every((file) => files.some((current) => current.path === file.path && current.content === file.content));
    if (baseVersion !== promotion.baseSkillVersion && !desired) throw new Error('Skill package changed since promotion review');
    return { input, candidate, currentPrincipal, alreadyApplied: desired };
  }
  /** Called after the existing skill writer verifies its package. */
  async completePromotion(proposal: ImprovementProposalEntity, change: Record<string, unknown>) {
    const context = await this.validatePromotion(proposal, change);
    if (!context) return;
    if (!context.alreadyApplied) throw new Error('Promoted skill package is not verified');
    const candidate = await this.candidates.get(context.input, context.candidate.id);
    if (candidate?.state === 'consolidated') return;
    // Contextual memory stays contextual; retain provenance and record the
    // applied proposal without copying procedure instructions to the principal.
    const records = (await this.store.all(context.input)).filter((record) => !record.deleted && record.metadata?.skillIds?.includes(proposal.targetId!));
    for (const record of records)
      await this.store.write(context.input, {
        path: record.path,
        body: record.body,
        title: record.title,
        expectedRevision: record.revision,
        sourceIds: record.sourceIds,
        taskId: record.taskId ?? undefined,
        metadata: { ...record.metadata!, promotedProposalId: proposal.id },
        authorize: (manager) => this.candidates.assertSources(manager, context.candidate, context.currentPrincipal),
      });
    const [reviewTable] = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_skill_source_review'");
    if (reviewTable) await this.db.query('DELETE FROM memory_skill_source_review WHERE skill_id=? AND project_id=?', [proposal.targetId, proposal.projectId]);
    if (candidate) await this.candidates.transition(context.input, candidate.id, candidate.revision, 'consolidated', { proposalId: proposal.id });
  }
}
