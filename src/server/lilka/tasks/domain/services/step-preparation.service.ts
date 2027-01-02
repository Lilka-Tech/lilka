import { Injectable } from '@nestjs/common';
import { isHumanGateStepKind } from '@/server/shared/constants/step-kind.constants';
import type { ExecutableAgencyStep } from '../../domain/use-cases/types';

@Injectable()
export class StepPreparationService {
  prepareExecutableSteps(rawSteps: ExecutableAgencyStep[]): ExecutableAgencyStep[] {
    const byId = new Map<string, ExecutableAgencyStep>();
    const ensure = (step: ExecutableAgencyStep): ExecutableAgencyStep => {
      const existing = byId.get(step.id);
      if (existing) {
        Object.assign(existing, step);
        existing.parallelChildren ??= [];
        return existing;
      }
      const next: ExecutableAgencyStep = { ...step, parallelChildren: [] };
      byId.set(next.id, next);
      return next;
    };

    for (const step of rawSteps) {
      const current = ensure(step);
      for (const child of step.parallelChildren ?? []) {
        const nextChild = ensure({ ...child, parentId: child.parentId ?? step.id });
        if (!current.parallelChildren?.some((item) => item.id === nextChild.id)) {
          current.parallelChildren?.push(nextChild);
        }
      }
    }

    for (const step of byId.values()) {
      if (!step.parentId) continue;
      const parent = byId.get(step.parentId);
      if (!parent) continue;
      parent.parallelChildren ??= [];
      if (!parent.parallelChildren.some((child) => child.id === step.id)) {
        parent.parallelChildren.push(step);
      }
    }

    return [...byId.values()].map((step) => ({
      ...step,
      parallelChildren: step.parallelChildren?.filter((child) => child.id !== step.id).sort((a, b) => a.id.localeCompare(b.id)),
    }));
  }

  rootExecutableSteps(steps: ExecutableAgencyStep[]): ExecutableAgencyStep[] {
    return steps
      .filter((step) => !step.parentId)
      .filter((step) => this.isExecutableStep(step))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  flattenSteps(steps: ExecutableAgencyStep[]): ExecutableAgencyStep[] {
    const result: ExecutableAgencyStep[] = [];
    const visit = (step: ExecutableAgencyStep) => {
      result.push(step);
      for (const child of step.parallelChildren ?? []) visit(child);
    };
    for (const step of steps) visit(step);
    return result;
  }

  isExecutableStep(step: ExecutableAgencyStep): boolean {
    return Boolean(
      isHumanGateStepKind(step.stepKind) || step.agent?.id || step.subAgency?.id || step.parallelChildren?.some((child) => this.isExecutableStep(child)),
    );
  }

  initializeAttemptCounters(records: { stepId: string; attempt?: number }[]): Map<string, number> {
    const map = new Map<string, number>();
    for (const record of records) {
      map.set(record.stepId, Math.max(map.get(record.stepId) ?? 0, record.attempt ?? 0));
    }
    return map;
  }

  nextAttempt(attemptsByStep: Map<string, number>, stepId: string): number {
    const next = (attemptsByStep.get(stepId) ?? 0) + 1;
    attemptsByStep.set(stepId, next);
    return next;
  }

  executionCount(step: ExecutableAgencyStep): number {
    const value = step.numberOfReexecutions ?? 1;
    return Math.max(1, Math.floor(value));
  }

  combineParallelOutputs(step: ExecutableAgencyStep, results: { ok: boolean; step: ExecutableAgencyStep; output?: string }[]): string {
    const outputs = results.filter((result): result is { ok: true; step: ExecutableAgencyStep; output: string } => result.ok);
    return [`Resultados paralelos de ${step.name}:`, ...outputs.map((result) => [`[${result.step.name}]`, result.output].join('\n'))].join('\n\n');
  }
}
