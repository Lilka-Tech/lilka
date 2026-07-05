import { Injectable } from '@nestjs/common';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { McpTransport, normalizeMcpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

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

export interface WorkspaceProjectSummary {
  id: string;
  name: string;
  icon: string | null;
  image: string | null;
  description: string | null;
  linkedAgencyId: string | null;
  linkedAgentId: string | null;
}

export interface WorkspaceStepSummary {
  id: string;
  name: string;
  description?: string | null;
  order: number;
  parentId: string | null;
  agentId: string | null;
  agentName: string | null;
  subAgencyId: string | null;
  subAgencyName: string | null;
  numberOfReexecutions: number | null;
  allowedNextStepIds: string[];
  maxRetries: number;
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
  transport: McpTransport;
  command?: string;
  url?: string;
}

export interface WorkspaceTriggerSummary {
  id: string;
  type: TriggerType;
  name: string | null;
  folderPath: string | null;
  agencyId: string | null;
  agentId: string | null;
  isActive: boolean;
  watchForAdditions: boolean;
  watchForModifications: boolean;
  filePattern: string | null;
  cronExpression: string | null;
  timezone: string | null;
  conversationId: string | null;
  resumePrompt: string | null;
  runOnce: boolean;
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

import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';

export interface WorkspaceModelSummary {
  id: string;
  name: string;
  provider: string;
  supportsTools: boolean;
  contextWindow: number | null;
}

@Injectable()
export class WorkspaceToolsMappers {
  mapModelSummary(model: ModelEntity): WorkspaceModelSummary {
    return {
      id: model.id,
      name: model.name,
      provider: model.provider?.name ?? 'Unknown',
      supportsTools: model.supportsTools,
      contextWindow: model.contextWindow ?? null,
    };
  }

  mapAgencySummary(agency: AgencyEntity | (AgencyEntity & { steps?: unknown[] })): WorkspaceAgencySummary {
    const steps = 'steps' in agency && Array.isArray((agency as { steps?: unknown[] }).steps) ? (agency as { steps: unknown[] }).steps : undefined;
    return {
      id: agency.id,
      name: agency.name,
      description: agency.description,
      outputPath: agency.outputPath ?? null,
      stepCount: steps?.length ?? 0,
    };
  }

  mapAgentSummary(agent: AgentEntity): WorkspaceAgentSummary {
    return {
      id: agent.id,
      name: agent.name,
      description: agent.description,
    };
  }

  mapProjectSummary(project: ProjectEntity): WorkspaceProjectSummary {
    return {
      id: project.id,
      name: project.name,
      icon: project.icon ?? null,
      image: project.image ?? null,
      description: project.description ?? null,
      linkedAgencyId: project.linkedAgencyId ?? null,
      linkedAgentId: project.linkedAgentIds?.[0] ?? null,
    };
  }

  mapStepSummary(step: StepEntity): WorkspaceStepSummary {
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
      numberOfReexecutions: step.numberOfReexecutions ?? null,
      allowedNextStepIds: step.allowedNextStepIds ?? [],
      maxRetries: step.maxRetries,
    };
  }

  mapSkillSummary(skill: SkillEntity): WorkspaceSkillSummary {
    return {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      groupId: skill.groupId ?? null,
      groupName: skill.group?.name ?? null,
    };
  }

  mapMcpSummary(mcp: McpEntity): WorkspaceMcpSummary {
    return {
      id: mcp.id,
      name: mcp.name,
      transport: normalizeMcpTransport(mcp.transport) as McpTransport,
      ...(mcp.command ? { command: mcp.command } : {}),
      ...(mcp.url ? { url: mcp.url } : {}),
    };
  }

  mapTriggerSummary(trigger: TriggerEntity): WorkspaceTriggerSummary {
    return {
      id: trigger.id,
      type: trigger.type ?? TriggerType.FILE_WATCH,
      name: trigger.name ?? null,
      folderPath: trigger.folderPath ?? null,
      agencyId: trigger.agencyId ?? null,
      agentId: trigger.agentId ?? null,
      isActive: trigger.isActive,
      watchForAdditions: trigger.watchForAdditions,
      watchForModifications: trigger.watchForModifications,
      filePattern: trigger.filePattern ?? null,
      cronExpression: trigger.cronExpression ?? null,
      timezone: trigger.timezone ?? null,
      conversationId: trigger.conversationId ?? null,
      resumePrompt: trigger.resumePrompt ?? null,
      runOnce: trigger.runOnce,
    };
  }

  mapTaskSummary(task: TaskEntity): WorkspaceTaskSummary {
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
}
