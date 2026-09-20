import { randomUUID } from 'node:crypto';
import type { TriggerExecutionEnvelope, TriggerSourceRefs } from '@/server/lilka/triggers/domain/types/trigger-execution.types';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { LifecycleHookEvent } from '@/server/shared/types/lifecycle-hook';

export function createHookTriggerExecutionEnvelope(input: {
  hookBindingId: string;
  hookEvent: LifecycleHookEvent;
  projectId: string;
  firedAt?: Date;
  source?: TriggerSourceRefs;
  workflowMode?: 'simple' | 'complex';
  stepIds?: string[];
}): TriggerExecutionEnvelope {
  return {
    id: randomUUID(),
    triggerId: input.hookBindingId,
    type: TriggerType.AGENT_RESPONSE_COMPLETE,
    projectId: input.projectId,
    firedAt: (input.firedAt ?? new Date()).toISOString(),
    source: input.source ?? {},
    hookBindingId: input.hookBindingId,
    hookEvent: input.hookEvent,
    workflowMode: input.workflowMode,
    stepIds: input.stepIds,
  };
}
