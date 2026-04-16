import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { PackageAgency, PackageAgent, PackageCommand, PackageSkill, PackageStep } from '../types/package.types';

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

export abstract class PackageImportMapperContract {
  abstract toSkillCreatePayload(skill: PackageSkill, ctx: SkillCreateContext): Partial<SkillEntity>;
  abstract toSkillFileCreatePayload(file: PackageSkill['files'][number], skillId: string): Partial<SkillFileEntity>;
  abstract toAgentCreatePayload(agent: PackageAgent, ctx: AgentCreateContext): Partial<AgentEntity>;
  abstract toCommandCreatePayload(command: PackageCommand, agentId: string): Partial<CommandEntity>;
  abstract toAgencyCreatePayload(agency: PackageAgency): Partial<AgencyEntity>;
  abstract toStepCreatePayload(step: PackageStep, ctx: StepCreateContext): Partial<StepEntity>;
}
