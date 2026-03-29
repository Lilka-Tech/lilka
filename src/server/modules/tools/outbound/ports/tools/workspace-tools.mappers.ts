import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';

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
