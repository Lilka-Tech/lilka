import { AgencyEntity } from '@/server/modules/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { StepEntity } from '@/server/modules/lilka/steps/domain/entities/step.entity';
import { SkillEntity } from '@/server/modules/lilka/skills/domain/entities/skill.entity';
import { McpEntity } from '@/server/modules/lilka/mcp/domain/entities/mcp.entity';
import { TriggerEntity } from '@/server/modules/lilka/triggers/domain/entities/trigger.entity';
import { TaskEntity } from '@/server/modules/lilka/tasks/domain/entities/task.entity';

export interface WorkspaceAgencySummary {
  id: string;
  name: string;
  description: string;
  outputPath: string | null;
  stepCount: number;
}

export interface WorkspaceAgentSummary {
  id: string;
  name: string;
  description: string;
}

export interface WorkspaceStepSummary {
  id: string;
  name: string;
  description?: string;
  order: number;
  parentId: string | null;
  agentId: string | null;
  agentName: string | null;
  subAgencyId: string | null;
  subAgencyName: string | null;
}

export function mapAgencySummary(agency: AgencyEntity): WorkspaceAgencySummary {
  return {
    id: agency.id,
    name: agency.name,
    description: agency.description,
    outputPath: agency.outputPath ?? null,
    stepCount: agency.steps?.length ?? 0,
  };
}

export function mapAgentSummary(agent: AgentEntity): WorkspaceAgentSummary {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
  };
}

export function mapStepSummary(step: StepEntity): WorkspaceStepSummary {
  return {
    id: step.id,
    name: step.name,
    description: step.description,
    order: step.order,
    parentId: step.parent?.id ?? null,
    agentId: step.agent?.id ?? null,
    agentName: step.agent?.name ?? null,
    subAgencyId: step.subAgency?.id ?? null,
    subAgencyName: step.subAgency?.name ?? null,
  };
}

export interface WorkspaceSkillSummary {
  id: string;
  name: string;
  description: string;
  groupId: string | null;
  groupName: string | null;
}

export interface WorkspaceMcpSummary {
  id: string;
  name: string;
  transport: string;
  command?: string;
  url?: string;
}

export interface WorkspaceTriggerSummary {
  id: string;
  type: 'file-watch' | 'cron';
  folderPath: string | null;
  agencyId: string;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string | null;
}

export interface WorkspaceTaskSummary {
  id: string;
  type: string;
  status: string;
  agencyId: string | null;
  input: string | null;
  output: string | null;
  createdAt: Date;
}

export function mapSkillSummary(skill: SkillEntity): WorkspaceSkillSummary {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    groupId: skill.groupId ?? null,
    groupName: skill.group?.name ?? null,
  };
}

export function mapMcpSummary(mcp: McpEntity): WorkspaceMcpSummary {
  return {
    id: mcp.id,
    name: mcp.name,
    transport: mcp.transport,
    ...(mcp.command ? { command: mcp.command } : {}),
    ...(mcp.url ? { url: mcp.url } : {}),
  };
}

export function mapTriggerSummary(trigger: TriggerEntity): WorkspaceTriggerSummary {
  return {
    id: trigger.id,
    type: trigger.type ?? 'file-watch',
    folderPath: trigger.folderPath,
    agencyId: trigger.agencyId,
    isActive: trigger.isActive,
    watchForAdditions: trigger.watchForAdditions,
    watchForModifications: trigger.watchForModifications,
    filePattern: trigger.filePattern ?? null,
  };
}

export function mapTaskSummary(task: TaskEntity): WorkspaceTaskSummary {
  return {
    id: task.id,
    type: task.type,
    status: task.status,
    agencyId: task.agencyId ?? null,
    input: task.input ?? null,
    output: task.output ?? null,
    createdAt: task.createdAt,
  };
}
