import type { ModelSnapshot } from './model-snapshot.type';
import type { ToolPermissionInput } from './tool-set-builder.type';

/**
 * Local read-only projection of an Agent used by the messages module.
 * Intentionally narrow — contains only the fields messages/ actually consumes.
 */
export interface AgentSnapshot {
  id: string;
  name: string;
  systemPrompt: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  toolPermissions?: ToolPermissionInput[];
  model?: ModelSnapshot;
}
