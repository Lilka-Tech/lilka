import { useMemo } from 'react';
import type { StepResponse } from '@/server/lilka/steps/inbound/response-dtos/step.response-dto';
import { autoLayout, type FlowLayout } from './FlowCanvas.helpers';

/**
 * useFlowLayout — memoised auto-layout for a flat list of steps.
 *
 * No persisted positions on the backend; we recompute deterministically
 * (no `Math.random`) on every change of the steps reference.
 */
export function useFlowLayout(steps: StepResponse[]): FlowLayout {
  return useMemo(() => autoLayout(steps), [steps]);
}
