import { randomUUID } from 'node:crypto';
import type { CurationAuthority } from '@/server/lilka/memories/domain/history.types';
import type { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { LifecycleHookEvent } from '@/server/shared/types/lifecycle-hook';

export type TriggerSourceRefs = {
  conversationId?: string;
  messageId?: string;
  taskId?: string;
  agencyId?: string;
  recordingId?: string;
  filePath?: string;
  chronicleId?: string;
  computerHistorySegmentId?: string;
  hookEvent?: LifecycleHookEvent;
  toolName?: string;
};

/** Server-authored provenance carried by every task created from a Lilka trigger. */
export type TriggerExecutionEnvelope = {
  id: string;
  triggerId: string;
  type: TriggerType;
  projectId?: string;
  firedAt: string;
  source: TriggerSourceRefs;
  curation?: CurationAuthority;
  hookBindingId?: string;
  hookEvent?: LifecycleHookEvent;
  workflowMode?: 'simple' | 'complex';
  stepIds?: string[];
};

export type TriggeredTaskContext = {
  projectId: string;
  triggerExecution: TriggerExecutionEnvelope;
};

export function createTriggerExecutionEnvelope(input: {
  triggerId: string;
  type: TriggerType;
  projectId: string;
  firedAt?: Date;
  source?: TriggerSourceRefs;
}): TriggerExecutionEnvelope {
  return {
    id: randomUUID(),
    triggerId: input.triggerId,
    type: input.type,
    projectId: input.projectId,
    firedAt: (input.firedAt ?? new Date()).toISOString(),
    source: input.source ?? {},
  };
}
