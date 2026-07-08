import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';

type AgencyStepLike = { agentId?: string | null; subAgencyId?: string | null; name?: string };

type AgencyStepsSource = Pick<AgencyResponse, 'steps'> | { steps?: AgencyStepLike[] | null };

function readAgencySteps(source: AgencyStepsSource): AgencyStepLike[] {
  return (source.steps ?? []) as AgencyStepLike[];
}

export function getAgencyStepCount(agency: AgencyStepsSource): number {
  return readAgencySteps(agency).length;
}

export function getAgencyAgentCount(agency: AgencyStepsSource): number {
  const agentIds = new Set<string>();
  for (const step of readAgencySteps(agency)) {
    if (step.agentId) agentIds.add(step.agentId);
  }
  return agentIds.size;
}

/** Short summary for agency list rows — workflow shape at a glance. */
export function getAgencyWorkflowMeta(agency: AgencyStepsSource): string {
  const stepCount = getAgencyStepCount(agency);
  const agentCount = getAgencyAgentCount(agency);
  if (stepCount === 0) return 'Sem etapas';
  const stepLabel = stepCount === 1 ? '1 etapa' : `${stepCount} etapas`;
  const agentLabel = agentCount === 1 ? '1 agente' : `${agentCount} agentes`;
  return `${stepLabel} · ${agentLabel}`;
}

export function findProjectsUsingAgency(projects: ProjectListItemResponse[], agencyId: string): ProjectListItemResponse[] {
  return projects.filter((project) => (project.linkedAgencyIds ?? []).includes(agencyId));
}

export const AGENCY_WORKFLOW_EXPLANATION =
  'Uma agência é um workflow: etapas encadeadas que delegam trabalho a agentes. O Kanban acompanha tasks; o fluxograma mostra a ordem das etapas.';

export const AGENCY_HARNESS_EXPLANATION =
  'O registro global fica no Workshop. Projetos vinculam a mesma agência no Harness para expor o workflow em Chat e Cowork com memórias e pasta local compartilhadas — sem duplicar a definição das etapas.';
