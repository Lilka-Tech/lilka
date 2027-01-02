import { Injectable } from '@nestjs/common';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import type { StepKind } from '@/server/shared/constants/step-kind.constants';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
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
  scopeType: string | null;
  scopeProjectId: string | null;
}

export interface WorkspaceProjectSummary {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  linkedAgencyId: string | null;
  linkedAgentId: string | null;
}

export interface WorkspaceStepSummary {
  id: string;
  name: string;
  description?: string | null;
  stationKind: StepKind;
  stepKind: StepKind;
  parentId: string | null;
  agentId: string | null;
  agentName: string | null;
  subAgencyId: string | null;
  subAgencyName: string | null;
  numberOfReexecutions: number | null;
  allowedNextStepIds: string[];
  allowedNextStationIds: string[];
  returnStationId: string | null;
  returnStepId: string | null;
  maxRetries: number;
  stationConfig?: StepEntity['stationConfig'];
  isParallelContainer: boolean;
  parallelChildIds: string[];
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
  title: string | null;
  type: string;
  status: string;
  agencyId: string | null;
  dependsOnTaskId: string | null;
  input: string | null;
  output: string | null;
  createdAt: Date;
}

import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { listModelCapabilities, type ModelCapability } from '@/shared/models/model-capabilities';

export interface WorkspaceModelSummary {
  id: string;
  name: string;
  provider: string;
  supportsTools: boolean;
  supportsStreaming: boolean;
  interactionKind: ModelEntity['interactionKind'];
  inputModalities: string[];
  outputModalities: string[];
  capabilities: ModelCapability[];
  pricePerMTokensIn: number | null;
  pricePerMTokensOut: number | null;
  pricePerMTokensCachedIn: number | null;
  contextWindow: number | null;
}

function stepReference(relation: { id: string; name: string } | null | undefined, fallbackId: string | null | undefined) {
  return { id: relation?.id ?? fallbackId ?? null, name: relation?.name ?? null };
}

@Injectable()
export class WorkspaceToolsMappers {
  mapModelSummary(model: ModelEntity): WorkspaceModelSummary {
    return {
      id: model.id,
      name: model.name,
      provider: model.provider?.name ?? 'Unknown',
      supportsTools: model.supportsTools,
      supportsStreaming: model.supportsStreaming,
      interactionKind: model.interactionKind,
      inputModalities: model.inputModalities ?? [],
      outputModalities: model.outputModalities ?? [],
      capabilities: listModelCapabilities(model),
      pricePerMTokensIn: model.pricePerMTokensIn ?? null,
      pricePerMTokensOut: model.pricePerMTokensOut ?? null,
      pricePerMTokensCachedIn: model.pricePerMTokensCachedIn ?? null,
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
      scopeType: agent.scopeType ?? null,
      scopeProjectId: agent.scopeProjectId ?? null,
    };
  }

  mapProjectSummary(project: ProjectEntity): WorkspaceProjectSummary {
    return {
      id: project.id,
      name: project.name,
      emoji: project.emoji ?? null,
      description: project.description ?? null,
      linkedAgencyId: project.linkedAgencyId ?? null,
      linkedAgentId: project.linkedAgentIds?.[0] ?? null,
    };
  }

  mapStepSummary(step: StepEntity): WorkspaceStepSummary {
    const parent = stepReference(step.parent, step.parentId);
    const agent = stepReference(step.agent, step.agentId);
    const subAgency = stepReference(step.subAgency, step.subAgencyId);
    const parallelChildIds = (step.parallelChildren ?? []).map((child) => child.id);
    const stepKind = step.stepKind ?? 'normal';
    const allowedNextStepIds = step.allowedNextStepIds ?? [];
    const returnStepId = step.returnStepId ?? null;
    return {
      id: step.id,
      name: step.name,
      description: step.description,
      stationKind: stepKind,
      stepKind,
      parentId: parent.id,
      agentId: agent.id,
      agentName: agent.name,
      subAgencyId: subAgency.id,
      subAgencyName: subAgency.name,
      numberOfReexecutions: step.numberOfReexecutions ?? null,
      allowedNextStepIds,
      allowedNextStationIds: allowedNextStepIds,
      returnStationId: returnStepId,
      returnStepId,
      maxRetries: step.maxRetries,
      stationConfig: step.stationConfig ?? null,
      isParallelContainer: parallelChildIds.length > 0,
      parallelChildIds,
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
      transport: mcp.transport as McpTransport,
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
    const clip = (value: string | null | undefined, max = 240): string | null => {
      if (!value) return null;
      const compact = value.replace(/\s+/g, ' ').trim();
      if (!compact) return null;
      return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact;
    };
    return {
      id: task.id,
      title: task.title ?? null,
      type: task.type,
      status: task.status,
      agencyId: task.agencyId ?? null,
      dependsOnTaskId: task.dependsOnTaskId ?? null,
      input: clip(task.input),
      output: clip(task.output),
      createdAt: task.createdAt,
    };
  }
}
