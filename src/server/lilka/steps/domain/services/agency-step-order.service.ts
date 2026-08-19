import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { AGENCY_MAX_EXECUTABLE_STEP_ORDER } from '@/server/shared/constants/agency-final-step.constants';
import { compareAgencySteps, isTerminalStepKind, type StepKind } from '@/server/shared/constants/step-kind.constants';

export type OrderableAgencyStep = {
  id: string;
  name?: string;
  order: number;
  parentId?: string | null;
  stepKind?: StepKind | null;
};

@Injectable()
export class AgencyStepOrderService {
  canonicalOrders<T extends OrderableAgencyStep>(steps: readonly T[]): Map<string, { order: number; stepKind: StepKind }> {
    const result = new Map<string, { order: number; stepKind: StepKind }>();
    const groups = new Map<string, T[]>();
    for (const step of steps) {
      const stepKind = step.stepKind ?? 'normal';
      if (isTerminalStepKind(stepKind)) {
        result.set(step.id, {
          order: stepKind === 'final' ? AGENCY_MAX_EXECUTABLE_STEP_ORDER + 1 : AGENCY_MAX_EXECUTABLE_STEP_ORDER + 2,
          stepKind,
        });
        continue;
      }
      const key = step.parentId ?? '__root__';
      groups.set(key, [...(groups.get(key) ?? []), step]);
    }
    for (const group of groups.values()) {
      group.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
      group.forEach((step, order) => {
        result.set(step.id, { order, stepKind: step.stepKind ?? 'normal' });
      });
    }
    return result;
  }

  sortForDisplay<T extends OrderableAgencyStep>(steps: readonly T[]): T[] {
    return [...steps].sort(compareAgencySteps);
  }

  executableSiblings<T extends OrderableAgencyStep>(steps: readonly T[], parentId: string | null): T[] {
    return steps.filter((step) => (step.parentId ?? null) === parentId && !isTerminalStepKind(step.stepKind));
  }

  nextExecutableOrder<T extends OrderableAgencyStep>(steps: readonly T[], parentId: string | null): number {
    const siblings = this.executableSiblings(steps, parentId);
    const next = siblings.length === 0 ? 0 : Math.max(...siblings.map((step) => step.order)) + 1;
    this.assertExecutableOrderInRange(next);
    return next;
  }

  assertExecutableOrderAvailable<T extends OrderableAgencyStep>(steps: readonly T[], parentId: string | null, order: number, excludeStepId?: string): void {
    this.assertExecutableOrderInRange(order);
    const siblings = this.executableSiblings(steps, parentId);
    const conflict = siblings.find((step) => step.id !== excludeStepId && step.order === order);
    if (!conflict) return;
    const nextOrder = this.nextExecutableOrder(steps, parentId);
    throw new ConflictException(
      `Step order ${order} is already used by "${conflict.name ?? conflict.id}" in this ${parentId ? 'parallel branch' : 'agency sequence'}. Use order ${nextOrder} to append, or update existing steps before retrying.`,
    );
  }

  private assertExecutableOrderInRange(order: number): void {
    if (!Number.isInteger(order) || order < 0 || order > AGENCY_MAX_EXECUTABLE_STEP_ORDER) {
      throw new BadRequestException(`Step order must be an integer between 0 and ${AGENCY_MAX_EXECUTABLE_STEP_ORDER}`);
    }
  }
}
