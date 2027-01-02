import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { applySkillFilePatches, skillPackageVersion, validateLearningSkillPackage } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { QuerySkillByIdUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-id.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { AgencyGraphTopologyService } from '@/server/lilka/steps/domain/services/agency-graph-topology.service';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import { EvalAgencyGraphService } from './eval-agency-graph.service';
import { EvalCompensationService } from './eval-compensation.service';
import { EvalProjectScopeService } from './eval-project-scope.service';
import { agencyEvalVersion, evalTargetVersion } from './eval-target-version';
import { MemoryEngineProposalAuthorityService } from './memory-engine-proposal-authority.service';
import { MemoryProposalTargetService } from './memory-proposal-target.service';
import { SkillProposalValidationService } from './skill-proposal-validation.service';

export type EvalApplyResult = {
  targetType: EvalTargetType;
  targetId: string | null;
  summary: string;
  details: Record<string, unknown>;
};

@Injectable()
export class EvalProposalApplierService {
  constructor(
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly skillFileSyncService: SkillFileSyncService,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly giveToolCallPermissionUseCase: GiveToolCallPermissionUseCase,
    @Optional() private readonly projectScope?: EvalProjectScopeService,
    @Optional() private readonly memoryTargets?: MemoryProposalTargetService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() private readonly authority?: MemoryEngineProposalAuthorityService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async apply(proposal: EvalProposalEntity) {
    const compensation = this.moduleRef?.get(EvalCompensationService, { strict: false });
    if (proposal.metadata?.compensationEffectId) {
      if (!compensation) throw new BadRequestException('Compensation executor unavailable');
      return compensation.apply(proposal);
    }
    await this.authority?.assertAllowed(proposal, true);
    await this.projectScope?.assertAllowed(proposal);
    const captured = await compensation?.capture(proposal);
    const result: EvalApplyResult = captured?.reconciled
      ? { targetType: proposal.targetType, targetId: captured.targetId, summary: 'Reconciled persisted applied effect', details: { reconciled: true } }
      : await this.applyTarget(proposal);
    await compensation?.complete(proposal, result.targetId);
    return result;
  }
  private async applyTarget(proposal: EvalProposalEntity): Promise<EvalApplyResult> {
    if (proposal.metadata?.reconciliationRequired)
      throw new ConflictException('Original evidence or process policy changed; reconcile the proposal before applying');
    if (proposal.projectId && !this.projectScope) throw new BadRequestException('Validação de escopo indisponível.');
    await this.authority?.assertAllowed(proposal, true);
    await this.projectScope?.assertAllowed(proposal);
    const change = proposal.proposedChange ?? {};
    switch (proposal.targetType) {
      case EvalTargetType.MEMORY_ENGINE: {
        const { MemoryEngineEvolutionService } = await import('./memory-engine-evolution.service.js');
        const evolution = this.moduleRef?.get(MemoryEngineEvolutionService, { strict: false });
        if (!evolution) throw new BadRequestException('Memory engine evolution unavailable');
        return evolution.apply(proposal);
      }
      case EvalTargetType.MEMORY: {
        if (!this.memoryTargets) throw new BadRequestException('Memory target unavailable');
        const owner = proposal.metadata?.memoryOwner as { type?: string; id?: string } | undefined;
        if (!proposal.projectId && (owner?.type !== 'user' || !owner.id)) throw new BadRequestException('Private memory owner required');
        const result = proposal.projectId
          ? await this.memoryTargets.apply(proposal.projectId, change, proposal.id)
          : await this.memoryTargets.applyPrivate(owner!.id!, change, proposal.id);
        return { targetType: EvalTargetType.MEMORY, targetId: proposal.targetId, summary: 'Updated project memory', details: result };
      }
      case EvalTargetType.AGENT_PROMPT:
        return this.applyAgentPrompt(proposal, change);
      case EvalTargetType.SKILL:
        return this.applySkill(proposal, change);
      case EvalTargetType.AGENCY:
        return this.applyAgency(proposal, change);
      case EvalTargetType.HOOK:
        return this.applyHook(proposal, change);
      case EvalTargetType.TOOL:
        return this.applyTool(proposal, change);
      default:
        throw new BadRequestException(`Unsupported target type: ${proposal.targetType}`);
    }
  }

  private async applyAgentPrompt(proposal: EvalProposalEntity, change: Record<string, unknown>): Promise<EvalApplyResult> {
    if (proposal.source !== 'eval-engine') return this.applyAgentPromptOnce(proposal, change);
    if (!this.database) throw new BadRequestException('Learning prompt transaction unavailable');
    return runSerializedTransaction(this.database, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS eval_prompt_effects (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
      const [existing] = await manager.query('SELECT payload FROM eval_prompt_effects WHERE id=?', [proposal.id]);
      const agentId = this.requireString(proposal.targetId ?? change.agentId, 'Agent target required');
      const current = await this.queryAgentByIdUseCase.execute(agentId as UUID);
      const digest = evalTargetVersion(JSON.stringify(change));
      if (existing) {
        const effect = JSON.parse(existing.payload);
        if (
          effect.agentId !== agentId ||
          effect.projectId !== proposal.projectId ||
          effect.digest !== digest ||
          evalTargetVersion(current.systemPrompt ?? '') !== effect.afterVersion
        )
          throw new ConflictException('Applied instructions changed; reconcile the learning checkpoint');
        return {
          targetType: EvalTargetType.AGENT_PROMPT,
          targetId: agentId,
          summary: 'Reconciled applied agent prompt improvement',
          details: { reconciled: true },
        };
      }
      const result = await this.applyAgentPromptOnce(proposal, change);
      const after = await this.queryAgentByIdUseCase.execute(agentId as UUID);
      await manager.query('INSERT INTO eval_prompt_effects VALUES (?,?)', [
        proposal.id,
        JSON.stringify({
          agentId,
          projectId: proposal.projectId,
          digest,
          afterPermissionsDigest: evalTargetVersion(
            JSON.stringify(
              (await manager.getRepository(ToolCallPermissionEntity).findBy({ agentId: agentId as UUID })).sort((a, b) => a.id.localeCompare(b.id)),
            ),
          ),
          before: current.systemPrompt,
          after: after.systemPrompt,
          afterVersion: evalTargetVersion(after.systemPrompt ?? ''),
          appliedAt: new Date().toISOString(),
        }),
      ]);
      return result;
    });
  }
  private async applyAgentPromptOnce(proposal: EvalProposalEntity, change: Record<string, unknown>): Promise<EvalApplyResult> {
    const agentId = this.requireString(proposal.targetId ?? change.agentId, 'Agent target id is required for agent prompt proposals');
    if (proposal.source === 'eval-engine' && typeof change.expectedVersion !== 'string')
      throw new BadRequestException('Learning prompt changes require a reviewed base version');
    if (typeof change.expectedVersion === 'string') {
      const current = await this.queryAgentByIdUseCase.execute(agentId as UUID);
      if (evalTargetVersion(current.systemPrompt ?? '') !== change.expectedVersion)
        throw new ConflictException('Agent instructions changed since review; reconcile the proposal before applying');
    }
    const agent = await this.updateAgentUseCase.execute(agentId as UUID, {
      systemPrompt: await this.resolveAgentPrompt(agentId, change),
    });

    const attachSkillId = typeof change.attachSkillId === 'string' ? change.attachSkillId : null;
    if (attachSkillId) {
      await this.giveToolCallPermissionUseCase.execute({
        agentId: agentId as UUID,
        kind: ToolCallPermissionKind.SKILL,
        skillId: attachSkillId as UUID,
      } as ToolCallPermissionEntity);
    }

    return {
      targetType: EvalTargetType.AGENT_PROMPT,
      targetId: agent.id,
      summary: `Updated system prompt for agent "${agent.name}"`,
      details: { agentId: agent.id, agentName: agent.name, attachedSkillId: attachSkillId },
    };
  }

  private async resolveAgentPrompt(agentId: string, change: Record<string, unknown>): Promise<string> {
    if (typeof change.systemPrompt === 'string' && change.systemPrompt.trim()) {
      return change.systemPrompt;
    }
    if (typeof change.systemPromptDelta === 'string' && change.systemPromptDelta.trim()) {
      const current = await this.queryAgentByIdUseCase.execute(agentId as UUID);
      const base = current.systemPrompt?.trim() ?? '';
      return base ? `${base}\n\n${change.systemPromptDelta.trim()}` : change.systemPromptDelta.trim();
    }
    throw new BadRequestException('proposedChange.systemPrompt or proposedChange.systemPromptDelta is required for agent prompt proposals');
  }

  private async applySkill(proposal: EvalProposalEntity, change: Record<string, unknown>): Promise<EvalApplyResult> {
    const { MemorySkillPromotionService } = await import('../../../memories/domain/services/memory-skill-promotion.service.js');
    const promotionService = change.memoryPromotion ? this.moduleRef?.get(MemorySkillPromotionService, { strict: false }) : null;
    if (change.memoryPromotion && !promotionService) throw new BadRequestException('Memory skill promotion unavailable');
    const promotion = await promotionService?.validatePromotion(proposal, change);
    if (promotion?.alreadyApplied) {
      await promotionService!.completePromotion(proposal, change);
      return {
        targetType: EvalTargetType.SKILL,
        targetId: proposal.targetId,
        summary: 'Reconciled applied memory skill promotion',
        details: { reconciled: true },
      };
    }
    const action = typeof change.action === 'string' ? change.action : proposal.targetId ? 'update' : 'create';

    const learnedPackage = change.learningPackage === true;
    if (proposal.source === 'eval-engine' && !learnedPackage) throw new BadRequestException('Learned skills require a validated package contract');
    if (learnedPackage && action !== 'create' && !change.filePatches)
      throw new BadRequestException('Learned skill edits require preserving anchored file patches');
    const learningProvenance =
      proposal.source === 'eval-engine' ? await this.moduleRef?.get(SkillProposalValidationService, { strict: false }).provenance(proposal.id) : undefined;
    if (proposal.source === 'eval-engine' && !learningProvenance) throw new BadRequestException('Learning skill provenance unavailable');
    if (learnedPackage && !proposal.projectId) throw new BadRequestException('Learned skills require a project');
    if (learnedPackage && action === 'create') {
      const validation = validateLearningSkillPackage(this.parseSkillFiles(change.files));
      // A model-provided success flag is not a script validation result.
      if (validation.scripts.length) {
        const validator = this.moduleRef?.get(SkillProposalValidationService, { strict: false });
        if (!validator) throw new BadRequestException('Script validator unavailable');
        await validator.assertValidated(proposal.id, this.parseSkillFiles(change.files));
      }
    }

    if (action === 'create') {
      const name = this.requireString(change.name ?? proposal.targetName, 'Skill name is required');
      const description = this.requireString(change.description, 'Skill description is required');
      const attachToAgentId = typeof change.attachToAgentId === 'string' ? change.attachToAgentId : null;
      const content = typeof change.content === 'string' ? change.content : typeof change.body === 'string' ? change.body : undefined;
      const [skill, error] = await this.createSkillUseCase.execute({
        name,
        description,
        content,
        files: this.parseSkillFiles(change.files),
        groupId: typeof change.groupId === 'string' ? change.groupId : undefined,
        projectId: proposal.projectId ?? undefined,
        learningProvenance,
        ...(proposal.source === 'eval-engine'
          ? { operationKey: `learning:${proposal.id}`, ...(attachToAgentId ? { bindToAgentId: attachToAgentId } : {}) }
          : {}),
      });
      if (error || !skill) throw new BadRequestException(error?.message ?? 'Failed to create skill');

      if (attachToAgentId && proposal.source !== 'eval-engine') {
        await this.giveToolCallPermissionUseCase.execute({
          agentId: attachToAgentId as UUID,
          kind: ToolCallPermissionKind.SKILL,
          skillId: skill.id as UUID,
        } as ToolCallPermissionEntity);
      }

      return {
        targetType: EvalTargetType.SKILL,
        targetId: skill.id,
        summary: `Created skill "${skill.name}"`,
        details: { skillId: skill.id, skillName: skill.name, attachedToAgentId: attachToAgentId },
      };
    }

    const skillId = this.requireString(proposal.targetId ?? change.skillId, 'Skill id is required for skill update proposals');
    if (change.filePatches || change.baseSkillVersion || promotion) {
      const query = this.moduleRef?.get(QuerySkillByIdUseCase, { strict: false });
      const mutations = this.moduleRef?.get(SkillMutationService, { strict: false });
      if (!query || !mutations || !proposal.projectId) throw new BadRequestException('Reviewed skill package services unavailable');
      const [current, queryError] = await query.execute(skillId);
      if (queryError || !current || current.originProjectId !== proposal.projectId) throw new BadRequestException('Skill does not belong to proposal project');
      const files = current.files?.map(({ path, content }) => ({ path, content })) ?? [];
      const expectedVersion =
        typeof change.baseSkillVersion === 'string'
          ? change.baseSkillVersion
          : (change.memoryPromotion as { baseSkillVersion?: string } | undefined)?.baseSkillVersion;
      if (!expectedVersion) throw new BadRequestException('Reviewed skill package requires base version');
      const next = change.filePatches ? applySkillFilePatches(files, change.filePatches) : this.parseSkillFiles(change.files);
      if (learnedPackage) {
        const validation = validateLearningSkillPackage(next);
        if (validation.scripts.length) {
          const validator = this.moduleRef?.get(SkillProposalValidationService, { strict: false });
          if (!validator) throw new BadRequestException('Script validator unavailable');
          await validator.assertValidated(proposal.id, next);
        }
      }
      const version = skillPackageVersion(current, files);
      if (version !== expectedVersion) throw new ConflictException('Skill package changed since review');
      const updated = await mutations.applyReviewedPackage({
        skillId,
        projectId: proposal.projectId,
        expectedVersion,
        files: next,
        learningProvenance,
        ...(proposal.source === 'eval-engine' ? { operationKey: `learning:${proposal.id}` } : {}),
        name: typeof change.name === 'string' ? change.name : undefined,
        description: typeof change.description === 'string' ? change.description : undefined,
      });
      await promotionService?.completePromotion(proposal, change);
      return {
        targetType: EvalTargetType.SKILL,
        targetId: skillId,
        summary: `Updated skill "${updated.name}"`,
        details: {
          skillId,
          updatedFiles: next.map((file) => file.path),
          baseSkillVersion: expectedVersion,
          version: skillPackageVersion(updated, updated.files),
        },
      };
    }
    const updatePayload: { id: string; name?: string; description?: string } = { id: skillId };
    if (typeof change.name === 'string') updatePayload.name = change.name;
    if (typeof change.description === 'string') updatePayload.description = change.description;

    const [updatedSkill, updateError] = await this.updateSkillUseCase.execute(updatePayload);
    if (updateError) throw new BadRequestException(updateError.message);

    const skillContent = typeof change.content === 'string' ? change.content : typeof change.body === 'string' ? change.body : undefined;
    const files = this.parseSkillFiles(change.files);
    if (skillContent !== undefined) {
      files.unshift({ path: 'SKILL.md', content: skillContent });
    }
    if (files.length > 0) {
      await this.skillFileSyncService.syncFiles(skillId, files);
      await this.skillFileSyncService.syncFilesystem(skillId);
    }

    await promotionService?.completePromotion(proposal, change);
    return {
      targetType: EvalTargetType.SKILL,
      targetId: skillId,
      summary: `Updated skill "${updatedSkill?.name ?? proposal.targetName ?? skillId}"`,
      details: { skillId, skillName: updatedSkill?.name ?? proposal.targetName ?? null, updatedFiles: files.map((file) => file.path) },
    };
  }

  private async applyAgency(proposal: EvalProposalEntity, change: Record<string, unknown>): Promise<EvalApplyResult> {
    const action = typeof change.action === 'string' ? change.action : 'update';
    if (proposal.source === 'eval-engine' && action === 'replace_graph') {
      if (!proposal.projectId || typeof change.expectedVersion !== 'string') throw new BadRequestException('Reviewed graph requires project and base version');
      const graph = this.moduleRef?.get(EvalAgencyGraphService, { strict: false });
      if (!graph) throw new BadRequestException('Reviewed graph executor unavailable');
      const result = await graph.apply({
        projectId: proposal.projectId,
        agencyId: this.requireString(proposal.targetId, 'Agency target required'),
        expectedVersion: change.expectedVersion,
        graph: change.graph,
        operationId: proposal.id,
        expectedPrincipal: typeof proposal.metadata?.learningPrincipalId === 'string' ? proposal.metadata.learningPrincipalId : undefined,
      });
      return { targetType: EvalTargetType.AGENCY, targetId: proposal.targetId, summary: 'Applied reviewed executable agency graph', details: result };
    }
    if (proposal.source === 'eval-engine') {
      const agencyId = this.requireString(proposal.targetId ?? change.agencyId, 'Learning requires an observed agency');
      const query = this.moduleRef?.get(QueryAgencyByIdUseCase, { strict: false });
      if (!query || typeof change.expectedVersion !== 'string') throw new BadRequestException('Learning agency changes require a reviewed base version');
      const current = await query.execute(agencyId as UUID);
      if (agencyEvalVersion(current) !== change.expectedVersion) throw new ConflictException('Agency changed since review');
      if (action !== 'update' && action !== 'update_step')
        throw new BadRequestException('Learning must improve an existing executable step; adding topology requires a separately reviewed graph');
      if (action === 'update_step' && !(current.steps ?? []).some((step) => step.id === change.stepId))
        throw new BadRequestException('Step does not belong to the observed agency');
      // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
      new AgencyGraphTopologyService().validate(current);
    }

    if (action === 'create_step') {
      const agencyId = this.requireString(change.agencyId ?? proposal.targetId, 'Agency id is required to create a step');
      const name = this.requireString(change.name, 'Step name is required');
      const step = await this.createStepUseCase.execute({
        agencyId,
        name,
        description: typeof change.description === 'string' ? change.description : undefined,
        agentId: typeof change.agentId === 'string' ? change.agentId : undefined,
      });

      return {
        targetType: EvalTargetType.AGENCY,
        targetId: agencyId,
        summary: `Created agency step "${step.name}"`,
        details: { agencyId, stepId: step.id, stepName: step.name },
      };
    }

    if (action === 'update_step') {
      const agencyId = typeof (proposal.targetId ?? change.agencyId) === 'string' ? String(proposal.targetId ?? change.agencyId) : null;
      let stepId = typeof change.stepId === 'string' && change.stepId.trim() ? change.stepId.trim() : null;
      if (!stepId && typeof change.station === 'string' && change.station.trim() && agencyId) {
        const query = this.moduleRef?.get(QueryAgencyByIdUseCase, { strict: false });
        const agency = await query?.execute(agencyId as UUID).catch(() => null);
        const wantedName = change.station.trim().toLowerCase();
        stepId = agency?.steps?.find((candidate) => candidate.name.trim().toLowerCase() === wantedName)?.id ?? null;
      }
      if (!stepId) throw new BadRequestException('Step id or matching station name is required for update_step');
      const rawRetries = change.maxRetries ?? change.max_retries;
      const maxRetries = typeof rawRetries === 'number' && Number.isInteger(rawRetries) && rawRetries >= 0 ? rawRetries : undefined;
      const step = await this.updateStepUseCase.execute({
        id: stepId,
        ...(typeof change.name === 'string' ? { name: change.name } : {}),
        ...(typeof change.description === 'string' ? { description: change.description } : {}),
        ...(typeof change.agentId === 'string' ? { agentId: change.agentId } : {}),
        ...(maxRetries !== undefined ? { maxRetries } : {}),
      });
      if (!step) throw new BadRequestException(`Step ${stepId} not found`);

      return {
        targetType: EvalTargetType.AGENCY,
        targetId: proposal.targetId,
        summary: `Updated agency step "${step.name}"`,
        details: { stepId: step.id, stepName: step.name, ...(maxRetries !== undefined ? { maxRetries } : {}) },
      };
    }

    const agencyId = this.requireString(proposal.targetId ?? change.agencyId, 'Agency id is required for agency proposals');
    const agency = await this.updateAgencyUseCase.execute(agencyId as UUID, {
      ...(typeof change.name === 'string' ? { name: change.name } : {}),
      ...(typeof change.description === 'string' ? { description: change.description } : {}),
    });

    return {
      targetType: EvalTargetType.AGENCY,
      targetId: agency.id,
      summary: `Updated agency "${agency.name}"`,
      details: { agencyId: agency.id, agencyName: agency.name },
    };
  }

  private async applyHook(proposal: EvalProposalEntity, change: Record<string, unknown>): Promise<EvalApplyResult> {
    const { DotAgentsHookLoaderService } = await import('@/server/lilka/hooks/application/services/dotagents-hook-loader.service.js');
    const hookLoader = this.moduleRef?.get(DotAgentsHookLoaderService, { strict: false });
    if (!hookLoader) throw new BadRequestException('DotAgentsHookLoaderService unavailable');
    const scope = proposal.projectId ? 'project' : 'user';
    const parsedPath = typeof change.path === 'string' ? /^\.?\/?(?:\.agents\/)?hooks\/([^/]+)\/([^/]+)\.ts$/i.exec(change.path.replaceAll('\\', '/')) : null;
    const rawTarget = typeof proposal.targetId === 'string' ? proposal.targetId.replace(/^hook:/, '') : '';
    const [targetDir, targetSlug] = rawTarget.includes('/') ? rawTarget.split('/', 2) : ['', rawTarget];
    const packSlug = typeof change.packSlug === 'string' && change.packSlug.trim() ? change.packSlug.trim() : null;
    const event = typeof change.event === 'string' && change.event.trim() ? change.event.trim() : !packSlug ? (parsedPath?.[1] ?? targetDir) : '';
    const slug = (typeof change.slug === 'string' && change.slug.trim() ? change.slug.trim() : (parsedPath?.[2] ?? targetSlug)).replace(/\.ts$/i, '');
    if (!slug) throw new BadRequestException('Hook slug is required for hook proposals');

    if (typeof change.enabled === 'boolean' && packSlug && typeof change.source !== 'string') {
      const updated = await hookLoader.setPackHookEnabled({ scope, projectId: proposal.projectId, packSlug, slug, enabled: change.enabled });
      return {
        targetType: EvalTargetType.HOOK,
        targetId: `${packSlug}/${slug}`,
        summary: `${change.enabled ? 'Enabled' : 'Disabled'} hook "${packSlug}/${slug}"`,
        details: { scope, packSlug, slug, enabled: change.enabled, path: updated.relativePath },
      };
    }

    const source = this.requireString(change.source, 'proposedChange.source is required for hook proposals');
    if (typeof change.expectedVersion === 'string') {
      const list = await hookLoader.list(proposal.projectId);
      const existing = list.hooks.find((h) => h.slug === slug && (packSlug ? h.packSlug === packSlug : h.event === event));
      if (existing && evalTargetVersion(existing.source) !== change.expectedVersion) {
        throw new ConflictException('Hook changed since review; reconcile the proposal before applying');
      }
    }
    const saved = packSlug
      ? await hookLoader.savePackHookSource({ scope, projectId: proposal.projectId, packSlug, slug, source })
      : await hookLoader.saveHookSource({
          scope,
          projectId: proposal.projectId,
          event: this.requireString(event, 'Hook event is required') as never,
          slug,
          source,
        });
    return {
      targetType: EvalTargetType.HOOK,
      targetId: `${packSlug ?? event}/${slug}`,
      summary: `Updated hook "${slug}"`,
      details: { scope, event: saved.event, packSlug, slug, path: saved.relativePath },
    };
  }

  private async applyTool(proposal: EvalProposalEntity, change: Record<string, unknown>): Promise<EvalApplyResult> {
    const { DotAgentsToolFilesService } = await import('@/server/lilka/tools/application/services/dotagents-tool-files.service.js');
    const { DotAgentsToolLoaderService } = await import('@/server/lilka/tools/application/services/dotagents-tool-loader.service.js');
    const toolFiles = this.moduleRef?.get(DotAgentsToolFilesService, { strict: false });
    if (!toolFiles) throw new BadRequestException('DotAgentsToolFilesService unavailable');
    const toolLoader = this.moduleRef?.get(DotAgentsToolLoaderService, { strict: false });
    const scope = proposal.projectId ? 'project' : 'user';
    const parsedPath = typeof change.path === 'string' ? /^\.?\/?(?:\.agents\/)?tools\/([^/]+)\/([^/]+)\.ts$/i.exec(change.path.replaceAll('\\', '/')) : null;
    const rawTarget = typeof proposal.targetId === 'string' ? proposal.targetId.replace(/^tool:/, '') : '';
    const [targetPack, targetSlug] = rawTarget.includes('/') ? rawTarget.split('/', 2) : ['', rawTarget];
    const packSlug = typeof change.packSlug === 'string' && change.packSlug.trim() ? change.packSlug.trim() : (parsedPath?.[1] ?? targetPack);
    const slug = (typeof change.slug === 'string' && change.slug.trim() ? change.slug.trim() : (parsedPath?.[2] ?? targetSlug)).replace(/\.ts$/i, '');
    if (!packSlug || !slug) throw new BadRequestException('Tool packSlug and slug are required for tool proposals');
    const source = this.requireString(change.source, 'proposedChange.source is required for tool proposals');

    if (typeof change.expectedVersion === 'string') {
      const catalog = proposal.projectId ? await toolFiles.listProjectTools(proposal.projectId) : await toolFiles.listGlobalCatalog();
      const existing = catalog.tools.find((t) => t.packSlug === packSlug && t.slug === slug);
      if (existing && evalTargetVersion(existing.source) !== change.expectedVersion) {
        throw new ConflictException('Tool changed since review; reconcile the proposal before applying');
      }
    }
    const saved = await toolFiles.saveToolSource({ scope, projectId: proposal.projectId, packSlug, slug, source });
    toolLoader?.invalidateProjectToolsCache(proposal.projectId ?? undefined);
    return {
      targetType: EvalTargetType.TOOL,
      targetId: `${packSlug}/${slug}`,
      summary: `Updated tool "${packSlug}/${slug}"`,
      details: { scope, packSlug, slug, path: saved.relativePath },
    };
  }

  private parseSkillFiles(value: unknown): Array<{ path: string; content: string }> {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item): item is { path: string; content: string } => {
        return Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as { path?: unknown }).path === 'string' &&
            typeof (item as { content?: unknown }).content === 'string',
        );
      })
      .map((item) => ({ path: item.path, content: item.content }));
  }

  private requireString(value: unknown, message: string): string {
    if (typeof value === 'string' && value.trim()) return value.trim();
    throw new BadRequestException(message);
  }
}
