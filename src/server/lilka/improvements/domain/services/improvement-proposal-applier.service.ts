import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { ImprovementProposalEntity } from '../entities/improvement-proposal.entity';
import { ImprovementProjectScopeService } from './improvement-project-scope.service';
import { improvementTargetVersion } from './improvement-target-version';
import { MemoryProposalTargetService } from './memory-proposal-target.service';

export type ImprovementApplyResult = {
  targetType: ImprovementTargetType;
  targetId: string | null;
  summary: string;
  details: Record<string, unknown>;
};

@Injectable()
export class ImprovementProposalApplierService {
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
    @Optional() private readonly projectScope?: ImprovementProjectScopeService,
    @Optional() private readonly memoryTargets?: MemoryProposalTargetService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async apply(proposal: ImprovementProposalEntity): Promise<ImprovementApplyResult> {
    if (proposal.metadata?.reconciliationRequired)
      throw new ConflictException('Original evidence or process policy changed; reconcile the proposal before applying');
    if (proposal.projectId && !this.projectScope) throw new BadRequestException('Validação de escopo indisponível.');
    await this.projectScope?.assertAllowed(proposal);
    const change = proposal.proposedChange ?? {};
    switch (proposal.targetType) {
      case ImprovementTargetType.MEMORY_ENGINE: {
        const { MemoryEngineEvolutionService } = await import('./memory-engine-evolution.service.js');
        const evolution = this.moduleRef?.get(MemoryEngineEvolutionService, { strict: false });
        if (!evolution) throw new BadRequestException('Memory engine evolution unavailable');
        return evolution.apply(proposal);
      }
      case ImprovementTargetType.MEMORY: {
        if (!proposal.projectId || !this.memoryTargets) throw new BadRequestException('Project memory target unavailable');
        const result = await this.memoryTargets.apply(proposal.projectId, change);
        return { targetType: ImprovementTargetType.MEMORY, targetId: proposal.targetId, summary: 'Updated project memory', details: result };
      }
      case ImprovementTargetType.AGENT_PROMPT:
        return this.applyAgentPrompt(proposal, change);
      case ImprovementTargetType.SKILL:
        return this.applySkill(proposal, change);
      case ImprovementTargetType.AGENCY:
        return this.applyAgency(proposal, change);
      default:
        throw new BadRequestException(`Unsupported target type: ${proposal.targetType}`);
    }
  }

  private async applyAgentPrompt(proposal: ImprovementProposalEntity, change: Record<string, unknown>): Promise<ImprovementApplyResult> {
    const agentId = this.requireString(proposal.targetId ?? change.agentId, 'Agent target id is required for agent prompt proposals');
    if (typeof change.expectedVersion === 'string') {
      const current = await this.queryAgentByIdUseCase.execute(agentId as UUID);
      if (improvementTargetVersion(current.systemPrompt ?? '') !== change.expectedVersion)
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
      targetType: ImprovementTargetType.AGENT_PROMPT,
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

  private async applySkill(proposal: ImprovementProposalEntity, change: Record<string, unknown>): Promise<ImprovementApplyResult> {
    const { MemorySkillPromotionService } = await import('../../../memories/domain/services/memory-skill-promotion.service.js');
    const promotionService = change.memoryPromotion ? this.moduleRef?.get(MemorySkillPromotionService, { strict: false }) : null;
    if (change.memoryPromotion && !promotionService) throw new BadRequestException('Memory skill promotion unavailable');
    const promotion = await promotionService?.validatePromotion(proposal, change);
    if (promotion?.alreadyApplied) {
      await promotionService!.completePromotion(proposal, change);
      return {
        targetType: ImprovementTargetType.SKILL,
        targetId: proposal.targetId,
        summary: 'Reconciled applied memory skill promotion',
        details: { reconciled: true },
      };
    }
    const action = typeof change.action === 'string' ? change.action : proposal.targetId ? 'update' : 'create';

    if (action === 'create') {
      const name = this.requireString(change.name ?? proposal.targetName, 'Skill name is required');
      const description = this.requireString(change.description, 'Skill description is required');
      const [skill, error] = await this.createSkillUseCase.execute({
        name,
        description,
        content: typeof change.content === 'string' ? change.content : undefined,
        files: this.parseSkillFiles(change.files),
        groupId: typeof change.groupId === 'string' ? change.groupId : undefined,
      });
      if (error || !skill) throw new BadRequestException(error?.message ?? 'Failed to create skill');

      const attachToAgentId = typeof change.attachToAgentId === 'string' ? change.attachToAgentId : null;
      if (attachToAgentId) {
        await this.giveToolCallPermissionUseCase.execute({
          agentId: attachToAgentId as UUID,
          kind: ToolCallPermissionKind.SKILL,
          skillId: skill.id as UUID,
        } as ToolCallPermissionEntity);
      }

      return {
        targetType: ImprovementTargetType.SKILL,
        targetId: skill.id,
        summary: `Created skill "${skill.name}"`,
        details: { skillId: skill.id, skillName: skill.name, attachedToAgentId: attachToAgentId },
      };
    }

    const skillId = this.requireString(proposal.targetId ?? change.skillId, 'Skill id is required for skill update proposals');
    const updatePayload: { id: string; name?: string; description?: string } = { id: skillId };
    if (typeof change.name === 'string') updatePayload.name = change.name;
    if (typeof change.description === 'string') updatePayload.description = change.description;

    const [updatedSkill, updateError] = await this.updateSkillUseCase.execute(updatePayload);
    if (updateError) throw new BadRequestException(updateError.message);

    const files = this.parseSkillFiles(change.files);
    if (typeof change.content === 'string') {
      files.unshift({ path: 'SKILL.md', content: change.content });
    }
    if (files.length > 0) {
      await this.skillFileSyncService.syncFiles(skillId, files);
      await this.skillFileSyncService.syncPromptTemplateAndFilesystem(skillId);
    }

    await promotionService?.completePromotion(proposal, change);
    return {
      targetType: ImprovementTargetType.SKILL,
      targetId: skillId,
      summary: `Updated skill "${updatedSkill?.name ?? proposal.targetName ?? skillId}"`,
      details: { skillId, skillName: updatedSkill?.name ?? proposal.targetName ?? null, updatedFiles: files.map((file) => file.path) },
    };
  }

  private async applyAgency(proposal: ImprovementProposalEntity, change: Record<string, unknown>): Promise<ImprovementApplyResult> {
    const action = typeof change.action === 'string' ? change.action : 'update';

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
        targetType: ImprovementTargetType.AGENCY,
        targetId: agencyId,
        summary: `Created agency step "${step.name}"`,
        details: { agencyId, stepId: step.id, stepName: step.name },
      };
    }

    if (action === 'update_step') {
      const stepId = this.requireString(change.stepId, 'Step id is required for update_step');
      const step = await this.updateStepUseCase.execute({
        id: stepId,
        ...(typeof change.name === 'string' ? { name: change.name } : {}),
        ...(typeof change.description === 'string' ? { description: change.description } : {}),
        ...(typeof change.agentId === 'string' ? { agentId: change.agentId } : {}),
      });
      if (!step) throw new BadRequestException(`Step ${stepId} not found`);

      return {
        targetType: ImprovementTargetType.AGENCY,
        targetId: proposal.targetId,
        summary: `Updated agency step "${step.name}"`,
        details: { stepId: step.id, stepName: step.name },
      };
    }

    const agencyId = this.requireString(proposal.targetId ?? change.agencyId, 'Agency id is required for agency proposals');
    const agency = await this.updateAgencyUseCase.execute(agencyId as UUID, {
      ...(typeof change.name === 'string' ? { name: change.name } : {}),
      ...(typeof change.description === 'string' ? { description: change.description } : {}),
    });

    return {
      targetType: ImprovementTargetType.AGENCY,
      targetId: agency.id,
      summary: `Updated agency "${agency.name}"`,
      details: { agencyId: agency.id, agencyName: agency.name },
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
