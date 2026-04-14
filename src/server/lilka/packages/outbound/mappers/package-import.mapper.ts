import { Injectable } from '@nestjs/common';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type {
  PackageAgency,
  PackageAgent,
  PackageCommand,
  PackageSkill,
  PackageStep,
} from '../../domain/types/package.types';

export interface SkillCreateContext {
  name: string;
  groupId: string | null;
}

export interface AgentCreateContext {
  name: string;
  modelId: string | null;
  skillIds: string[];
}

export interface StepCreateContext {
  agencyId: string;
  agentId: string | null;
  subAgencyId: string | null;
  parentId: string | null;
}

@Injectable()
export class PackageImportMapper {
  toSkillCreatePayload(skill: PackageSkill, ctx: SkillCreateContext): Partial<SkillEntity> {
    return {
      name: ctx.name,
      description: skill.description,
      groupId: ctx.groupId,
    };
  }

  toSkillFileCreatePayload(
    file: PackageSkill['files'][number],
    skillId: string,
  ): Partial<SkillFileEntity> {
    return {
      path: file.path,
      content: file.content,
      skill: { id: skillId } as SkillEntity,
    };
  }

  toAgentCreatePayload(agent: PackageAgent, ctx: AgentCreateContext): Partial<AgentEntity> {
    return {
      name: ctx.name,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      temperature: agent.temperature ?? undefined,
      maxTokens: agent.maxTokens ?? undefined,
      topP: agent.topP ?? undefined,
      presencePenalty: agent.presencePenalty ?? undefined,
      frequencyPenalty: agent.frequencyPenalty ?? undefined,
      model: ctx.modelId ? ({ id: ctx.modelId } as AgentEntity['model']) : undefined,
      skills: ctx.skillIds.map((id) => ({ id }) as SkillEntity),
    };
  }

  toCommandCreatePayload(command: PackageCommand, agentId: string): Partial<CommandEntity> {
    return {
      name: command.name,
      description: command.description,
      inputTemplate: command.inputTemplate ?? undefined,
      agent: { id: agentId } as AgentEntity,
    };
  }

  toAgencyCreatePayload(agency: PackageAgency): Partial<AgencyEntity> {
    return {
      name: agency.name,
      description: agency.description,
      outputFormat: agency.outputFormat,
      enableDirectChat: agency.enableDirectChat,
    };
  }

  toStepCreatePayload(step: PackageStep, ctx: StepCreateContext): Partial<StepEntity> {
    return {
      name: step.name,
      description: step.description ?? undefined,
      order: step.order,
      isQualityGate: step.isQualityGate,
      maxRetries: step.maxRetries,
      numberOfReexecutions: step.numberOfReexecutions ?? undefined,
      agencyId: ctx.agencyId,
      agentId: ctx.agentId ?? undefined,
      subAgencyId: ctx.subAgencyId ?? undefined,
      parentId: ctx.parentId ?? undefined,
    };
  }
}
