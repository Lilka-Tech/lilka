import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { IMPROVEMENT_PROPOSAL_CREATOR, type ImprovementProposalCreator } from '@/server/lilka/improvements/domain/contracts/improvement-proposal-creator.port';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import {
  applySkillFilePatches,
  type SkillPackageFile,
  skillPackageVersion,
  validateLearningSkillPackage,
} from '@/server/lilka/skills/domain/services/skill-learning-package';
import { validateSkillScripts } from '@/server/lilka/skills/domain/services/skill-script-validation';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { QueryImprovementProposalByIdUseCase } from '../use-cases/query-improvement-proposal-by-id.use-case';
import { ImprovementProjectScopeService } from './improvement-project-scope.service';

export { skillValidationDigest } from './skill-validation-digest';

import type { SkillLearningProvenance } from '@/server/lilka/skills/domain/services/skill-learning-provenance';
import { LearningSignalSchema } from '../learning-signal.types';
import { skillValidationDigest } from './skill-validation-digest';

@Injectable()
export class SkillProposalValidationService {
  private readonly pendingValidation = new Map<string, Promise<Awaited<ReturnType<SkillProposalValidationService['validateOnce']>>>>();
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(QueryImprovementProposalByIdUseCase) private readonly proposals: QueryImprovementProposalByIdUseCase,
    @Inject(ImprovementProjectScopeService) private readonly scope: ImprovementProjectScopeService,
    @Inject(MemoryEngineAccessService) private readonly access: MemoryEngineAccessService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async validate(input: { id: string; expectedPrincipal?: string }) {
    const principal = await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: input.expectedPrincipal });
    if (!principal.principalId) throw new BadRequestException('Skill validation requires an account');
    const key = `${principal.principalId}:${input.id}`;
    let pending = this.pendingValidation.get(key);
    if (!pending) {
      pending = this.validateOnce({ ...input, expectedPrincipal: principal.principalId }).finally(() => this.pendingValidation.delete(key));
      this.pendingValidation.set(key, pending);
    }
    const result = await pending;
    await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: principal.principalId });
    return result;
  }
  private async validateOnce(input: { id: string; expectedPrincipal?: string }) {
    const principal = await this.access.resolve({
      scopeType: MemoryStoreScopeType.USER,
      expectedPrincipal: input.expectedPrincipal,
    });
    const proposal = await this.proposals.execute(input.id);
    await this.scope.assertAllowed(proposal);
    if (proposal.targetType !== ImprovementTargetType.SKILL || !proposal.projectId || proposal.status !== ImprovementProposalStatus.PENDING)
      throw new BadRequestException('Only pending project skill proposals can be validated');
    await this.assertLearningSources(proposal, principal.principalId);
    const change = proposal.proposedChange ?? {};
    if (change.learningPackage !== true) throw new BadRequestException('Script validation requires an explicit learned package contract');
    let files: SkillPackageFile[];
    if (proposal.targetId) {
      const current = await this.db.getRepository(SkillEntity).findOneByOrFail({ id: proposal.targetId });
      const previous = await this.db.getRepository(SkillFileEntity).find({ where: { skill: { id: proposal.targetId } } });
      if (current.originProjectId !== proposal.projectId || skillPackageVersion(current, previous) !== change.baseSkillVersion)
        throw new BadRequestException('Skill ownership or reviewed base changed');
      files = change.filePatches ? applySkillFilePatches(previous, change.filePatches) : this.files(change.files);
    } else files = this.files(change.files);
    validateLearningSkillPackage(files);
    const packageDigest = skillValidationDigest(files);
    const scripts = await validateSkillScripts(files);
    // Reauthorize after the long-running subprocess; changing account invalidates this run.
    await this.access.resolve({
      scopeType: MemoryStoreScopeType.USER,
      expectedPrincipal: principal.principalId,
    });
    const fresh = await this.proposals.execute(input.id);
    await this.scope.assertAllowed(fresh);
    if (
      JSON.stringify(fresh.proposedChange) !== JSON.stringify(proposal.proposedChange) ||
      fresh.status !== ImprovementProposalStatus.PENDING ||
      fresh.projectId !== proposal.projectId ||
      fresh.targetId !== proposal.targetId ||
      fresh.source !== proposal.source ||
      fresh.targetType !== proposal.targetType ||
      fresh.title !== proposal.title ||
      fresh.rationale !== proposal.rationale ||
      fresh.validationPlan !== proposal.validationPlan ||
      fresh.targetName !== proposal.targetName ||
      JSON.stringify(fresh.metadata) !== JSON.stringify(proposal.metadata)
    )
      throw new BadRequestException('Proposal changed during script validation');
    await this.assertLearningSources(fresh, principal.principalId);
    if (fresh.targetId) {
      const current = await this.db.getRepository(SkillEntity).findOneByOrFail({ id: fresh.targetId });
      const previous = await this.db.getRepository(SkillFileEntity).find({ where: { skill: { id: fresh.targetId } } });
      if (current.originProjectId !== fresh.projectId || skillPackageVersion(current, previous) !== change.baseSkillVersion)
        throw new BadRequestException('Skill ownership or reviewed base changed during script validation');
    }
    const passed = scripts.every((script) => script.passed);
    await this.db.query(
      'CREATE TABLE IF NOT EXISTS skill_package_validations (proposal_id TEXT PRIMARY KEY, package_digest TEXT NOT NULL, result TEXT NOT NULL)',
    );
    const result = { passed, packageDigest, scripts };
    await this.db.query(
      'INSERT INTO skill_package_validations VALUES (?,?,?) ON CONFLICT(proposal_id) DO UPDATE SET package_digest=excluded.package_digest,result=excluded.result',
      [input.id, packageDigest, JSON.stringify(result)],
    );
    if (passed) {
      // Existing owner preference remains authoritative. The automatic policy
      // independently checks this persisted exact digest and all apply gates.
      await this.access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: principal.principalId });
      if (this.moduleRef) {
        await this.moduleRef.get<ImprovementProposalCreator>(IMPROVEMENT_PROPOSAL_CREATOR, { strict: false })?.applyAutomaticPolicy(input.id);
      }
    }
    return result;
  }
  private async assertLearningSources(proposal: ImprovementProposalEntity, principalId: string | undefined) {
    if (proposal.source !== 'learning-engine') return;
    const provenance = await this.provenance(proposal.id);
    if (!principalId || provenance.principalId !== principalId) throw new BadRequestException('Learning skill belongs to another account');
    for (const [id, hash] of Object.entries(provenance.sourceHashes)) {
      const source = await this.db.getRepository(HistorySourceEntity).findOneBy({ id, principalId, state: 'available' });
      if (!source || source.hash !== hash || source.projectId !== proposal.projectId)
        throw new BadRequestException('Learning skill source was revoked or changed');
    }
  }
  private files(value: unknown): SkillPackageFile[] {
    if (!Array.isArray(value) || value.some((file) => !file || typeof file.path !== 'string' || typeof file.content !== 'string'))
      throw new BadRequestException('Skill files required');
    return value;
  }

  async provenance(proposalId: string): Promise<SkillLearningProvenance> {
    const proposal = await this.proposals.execute(proposalId);
    const [row] = await this.db.query('SELECT payload FROM learning_signals WHERE id=?', [proposal.metadata?.learningSignalId]);
    if (!row) throw new BadRequestException('Learning skill provenance unavailable');
    const signal = LearningSignalSchema.parse(JSON.parse(row.payload));
    if (signal.scope.type !== 'project' || signal.scope.id !== proposal.projectId || !signal.proposalIds.includes(proposalId))
      throw new BadRequestException('Learning skill provenance scope changed');
    return { principalId: signal.principalId, projectId: signal.scope.id, sourceHashes: signal.sourceHashes };
  }

  async assertValidated(proposalId: string, files: SkillPackageFile[]) {
    const [table] = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='skill_package_validations'");
    const [record] = table ? await this.db.query('SELECT package_digest,result FROM skill_package_validations WHERE proposal_id=?', [proposalId]) : [];
    if (!record || record.package_digest !== skillValidationDigest(files) || JSON.parse(record.result).passed !== true)
      throw new BadRequestException('New learned scripts require successful isolated validation of this exact package');
  }
}
