import type { HookEventName } from '@/server/shared/hooks';
import type { HookPlanDefinition } from '../../application/planning/effective-hook-plan-resolver';
import type { SinkLifecycleEvent } from '../../application/runtime/scoped-lifecycle-sink';

export type HookDecisionEnrichInput = {
  projectId: string | undefined;
  eventName: HookEventName;
  event: SinkLifecycleEvent;
  state: Record<string, unknown>;
  definitions: HookPlanDefinition[];
};

/** @deprecated Compatibility shim for existing integrations. Hooks use deterministic metadata only. */
export class HookDecisionEvaluationService {
  // biome-ignore lint/complexity/noUselessConstructor: Preserve the removed service constructor ABI without accessing its dependencies.
  constructor(_legacyDataSource?: unknown, _legacySecrets?: unknown) {}

  async enrichMetadata(_input: HookDecisionEnrichInput): Promise<Record<string, unknown>> {
    return {};
  }
}
