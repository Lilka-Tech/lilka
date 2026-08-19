import { describe, expect, it } from 'bun:test';
import { AgencyStepOrderService } from '@/server/lilka/steps/domain/services/agency-step-order.service';
import { AGENCY_MAX_EXECUTABLE_STEP_ORDER } from '@/server/shared/constants/agency-final-step.constants';

describe('AgencyStepOrderService', () => {
  const service = new AgencyStepOrderService();

  it('sorts executable steps before final and fail regardless of legacy numeric orders', () => {
    const steps = [
      { id: 'fail', order: 10002, stepKind: 'fail' as const },
      { id: 'final', order: 9999, stepKind: 'final' as const },
      { id: 'executor', order: 10001, stepKind: 'normal' as const },
      { id: 'reviewer', order: 10000, stepKind: 'quality_gate' as const },
    ];

    expect(service.sortForDisplay(steps).map((step) => step.id)).toEqual(['reviewer', 'executor', 'final', 'fail']);
  });

  it('keeps sibling groups isolated when calculating append order', () => {
    const steps = [
      { id: 'a', order: 3, stepKind: 'normal' as const, parentId: 'parent-a' },
      { id: 'b', order: 8, stepKind: 'normal' as const, parentId: 'parent-b' },
    ];

    expect(service.nextExecutableOrder(steps, 'parent-a')).toBe(4);
    expect(service.nextExecutableOrder(steps, 'parent-b')).toBe(9);
  });

  it('rejects executable orders in the reserved terminal range', () => {
    expect(() => service.assertExecutableOrderAvailable([], null, AGENCY_MAX_EXECUTABLE_STEP_ORDER + 1)).toThrow(/between 0 and/);
  });
});
