import { type MergeRuntimeSnapshotContext, materializeRuntimeProfileOverrides } from '@/server/shared/cognitive/runtime-behavior-profiles';
import type { AgentRuntimeBehaviorOverrides, AgentRuntimeProfileId } from '@/server/shared/types/agent-runtime-behavior';
import {
  RUNTIME_CONTEXT_BEHAVIOR_KEYS,
  type RuntimeContextBehaviorKey,
  type RuntimeContextBehaviorSnapshot,
} from '@/server/shared/types/runtime-context-behavior';

export type { MergeRuntimeSnapshotContext };

export function mergeRuntimeBehaviorSnapshots(
  projectSnapshots: Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>>,
  profileId: AgentRuntimeProfileId | null | undefined,
  agentOverrides: AgentRuntimeBehaviorOverrides | null | undefined,
  context: MergeRuntimeSnapshotContext = {},
): Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>> {
  const profileOverrides = materializeRuntimeProfileOverrides(profileId, context);
  const merged: Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>> = { ...projectSnapshots };

  for (const key of RUNTIME_CONTEXT_BEHAVIOR_KEYS) {
    const base = projectSnapshots[key];
    const profileEntry = profileOverrides[key];
    const agentEntry = agentOverrides?.[key];
    if (!base && !profileEntry && !agentEntry) {
      delete merged[key];
      continue;
    }
    merged[key] = {
      enabled: agentEntry?.enabled ?? profileEntry?.enabled ?? base?.enabled ?? false,
      prompts: { ...(base?.prompts ?? {}), ...(profileEntry?.prompts ?? {}), ...(agentEntry?.prompts ?? {}) },
    };
  }

  return merged;
}
