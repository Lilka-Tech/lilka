import { t as uiText } from '@/client/lilka/i18n';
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
  if (stepCount === 0) return uiText('agencies.no.steps.601e70');
  const stepLabel = stepCount === 1 ? '1 etapa' : uiText('agencies.steps.d7a7d0', { value0: stepCount });
  const agentLabel = agentCount === 1 ? uiText('agencies.1.agent.03499d') : uiText('agencies.agents.b60236', { value0: agentCount });
  return `${stepLabel} · ${agentLabel}`;
}

export function findProjectsUsingAgency(projects: ProjectListItemResponse[], agencyId: string): ProjectListItemResponse[] {
  return projects.filter((project) => (project.linkedAgencyIds ?? []).includes(agencyId));
}

export const AGENCY_WORKFLOW_EXPLANATION = uiText('agencies.an.agency.is.a.workflow.linked.steps.that.delegate.4c230c');

export const AGENCY_HARNESS_EXPLANATION = uiText('agencies.the.global.registry.is.in.workshop.projects.link.the.81ec27');
