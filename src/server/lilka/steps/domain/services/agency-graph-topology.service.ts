import { BadRequestException, Injectable } from '@nestjs/common';
import { isHumanGateStepKind, isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';

export type AgencyGraphStep = {
  id: string;
  name: string;
  parentId?: string | null;
  agentId?: string | null;
  agent?: { id?: string | null } | null;
  subAgencyId?: string | null;
  subAgency?: { id?: string | null } | null;
  stepKind?: string | null;
  allowedNextStepIds?: string[] | null;
  parallelChildren?: AgencyGraphStep[];
};

export type AgencyGraphValidation = {
  entryStep: AgencyGraphStep | null;
  executableSteps: AgencyGraphStep[];
  unreachableSteps: AgencyGraphStep[];
};

@Injectable()
export class AgencyGraphTopologyService {
  isExecutable(step: AgencyGraphStep): boolean {
    return Boolean(
      isHumanGateStepKind(step.stepKind) ||
        step.agentId ||
        step.agent?.id ||
        step.subAgencyId ||
        step.subAgency?.id ||
        step.parallelChildren?.some((child) => this.isExecutable(child)),
    );
  }

  rootExecutableSteps(steps: readonly AgencyGraphStep[]): AgencyGraphStep[] {
    return steps.filter((step) => !step.parentId && !isTerminalStepKind(step.stepKind) && this.isExecutable(step)).sort((a, b) => a.id.localeCompare(b.id));
  }

  reachableStepIds(steps: readonly AgencyGraphStep[], entryStepId: string): Set<string> {
    // Connector/container nodes are not valid entries, but their arrows remain
    // part of the graph and can connect two executable roots.
    const roots = steps.filter((step) => !step.parentId && !isTerminalStepKind(step.stepKind));
    const byId = new Map(roots.map((step) => [step.id, step]));
    const reached = new Set<string>();
    const pending = [entryStepId];
    while (pending.length > 0) {
      const id = pending.pop();
      if (!id || reached.has(id)) continue;
      const step = byId.get(id);
      if (!step) continue;
      reached.add(id);
      for (const targetId of step.allowedNextStepIds ?? []) if (byId.has(targetId) && !reached.has(targetId)) pending.push(targetId);
    }
    return reached;
  }

  validate(agency: { id: string; name: string; entryStepId?: string | null; steps?: AgencyGraphStep[] | null }): AgencyGraphValidation {
    const steps = agency.steps ?? [];
    const topologySteps: AgencyGraphStep[] = [];
    const collect = (step: AgencyGraphStep) => {
      topologySteps.push(step);
      for (const child of step.parallelChildren ?? []) collect(child);
    };
    for (const step of steps) collect(step);
    for (const step of topologySteps) {
      const routes = step.allowedNextStepIds ?? [];
      const aggregator = !step.parentId && Boolean(step.subAgencyId || step.subAgency?.id || step.parallelChildren?.length);
      if (step.parentId && routes.length > 0) {
        throw new BadRequestException(`Parallel branch "${step.name}" cannot own workflow routes; its parent owns the continuation.`);
      }
      if (aggregator && routes.length !== 1) {
        throw new BadRequestException(`Aggregator station "${step.name}" must have exactly one next station before the line can run.`);
      }
    }
    const executableSteps = this.rootExecutableSteps(steps);
    if (executableSteps.length === 0) return { entryStep: null, executableSteps, unreachableSteps: [] };
    if (!agency.entryStepId) throw new BadRequestException(`Line "${agency.name}" has executable stations but no entryStationId.`);
    const entryStep = executableSteps.find((step) => step.id === agency.entryStepId) ?? null;
    if (!entryStep) {
      throw new BadRequestException(`Line "${agency.name}" entryStationId must reference an executable, nonterminal root station in the same line.`);
    }
    const reached = this.reachableStepIds(steps, entryStep.id);
    const unreachableSteps = executableSteps.filter((step) => !reached.has(step.id));
    if (unreachableSteps.length > 0) {
      throw new BadRequestException(
        `Line "${agency.name}" has unreachable executable stations from entry "${entryStep.name}": ${unreachableSteps.map((step) => `${step.name} (${step.id})`).join(', ')}.`,
      );
    }
    return { entryStep, executableSteps, unreachableSteps };
  }

  assertEntryReference(agency: { id: string; name: string; steps?: AgencyGraphStep[] | null }, entryStepId: string): AgencyGraphStep {
    const step = this.rootExecutableSteps(agency.steps ?? []).find((candidate) => candidate.id === entryStepId);
    if (!step) throw new BadRequestException(`Line "${agency.name}" entryStationId must reference an executable, nonterminal root station in the same line.`);
    return step;
  }
}
