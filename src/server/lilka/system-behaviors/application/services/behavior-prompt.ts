import { createHash } from 'node:crypto';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import { ACTIVITY_STATUS_SYSTEM_PROMPT, SYSTEM_BEHAVIOR_DEFINITIONS, type SystemBehaviorKey } from '@/server/shared/types/system-behavior';

// Single source of truth lives in the behavior definitions module; kept as a named alias for the
// activity-message fallback path.
export const STATUS_AGENT_PROMPT = ACTIVITY_STATUS_SYSTEM_PROMPT;
export function promptRevision(prompt: string): string {
  return createHash('sha256').update(prompt).digest('hex');
}
export function behaviorAgentId(projectId: string, key: string): string {
  const hash = promptRevision(`lilka:behavior-agent:v1:${projectId}:${key}`);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/**
 * Effective agent-less behavior configuration, merging the definition defaults with the
 * project-owned overrides stored in the settings row. Only meaningful for behaviors whose
 * `kind` is `agent-less` (context-compression, streaming-status).
 */
export type AgentlessBehaviorExecutorKind = 'model' | 'acp' | 'decision';

export type AgentlessBehaviorConfig = {
  systemPrompt: string;
  taskPrompt: string;
  executorKind: AgentlessBehaviorExecutorKind;
  modelId: string | null;
  agentId: string | null;
  decisionModelId: string | null;
};

export function pickExecutorPromptFields(prompts: Record<string, string>): Record<string, string> {
  const executorKind: AgentlessBehaviorExecutorKind =
    prompts.executorKind === 'decision'
      ? 'decision'
      : prompts.executorKind === 'acp' || (!prompts.executorKind && prompts.agentId?.trim() && !prompts.modelId?.trim())
        ? 'acp'
        : 'model';
  const fields: Record<string, string> = { executorKind };
  if (executorKind === 'acp' && prompts.agentId?.trim()) fields.agentId = prompts.agentId.trim();
  if (executorKind === 'model' && prompts.modelId?.trim()) fields.modelId = prompts.modelId.trim();
  if (executorKind === 'decision' && prompts.decisionModelId?.trim()) fields.decisionModelId = prompts.decisionModelId.trim();
  return fields;
}

export function resolveAgentlessConfig(key: SystemBehaviorKey, prompts: Record<string, string>): AgentlessBehaviorConfig {
  const defaults = SYSTEM_BEHAVIOR_DEFINITIONS[key].defaultPrompts;
  // Preserve customizations from earlier schemas: compression historically stored the prompt under
  // `conversation`/`prompt`; streaming under `prompt`. Prefer the explicit systemPrompt when set.
  const legacy = key === 'context-compression' ? prompts.conversation : undefined;
  const systemPrompt = prompts.systemPrompt?.trim() || prompts.prompt?.trim() || legacy?.trim() || (defaults.systemPrompt ?? '');
  const taskPrompt = prompts.taskPrompt ?? defaults.taskPrompt ?? '';
  const executorKind: AgentlessBehaviorExecutorKind =
    prompts.executorKind === 'decision'
      ? 'decision'
      : prompts.executorKind === 'acp' || (!prompts.executorKind && prompts.agentId?.trim() && !prompts.modelId?.trim())
        ? 'acp'
        : 'model';
  const modelId = executorKind === 'model' && prompts.modelId?.trim() ? prompts.modelId.trim() : null;
  const agentId = executorKind === 'acp' && prompts.agentId?.trim() ? prompts.agentId.trim() : null;
  const decisionModelId = executorKind === 'decision' && prompts.decisionModelId?.trim() ? prompts.decisionModelId.trim() : null;
  return { systemPrompt, taskPrompt, executorKind, modelId, agentId, decisionModelId };
}

/** Deterministic revision for optimistic concurrency on the settings row (no agent needed). */
export function behaviorSettingsRevision(prompts: Record<string, string>): string {
  const stable = Object.fromEntries(Object.entries(prompts).sort(([a], [b]) => a.localeCompare(b)));
  return promptRevision(JSON.stringify(stable));
}
export function migrateCompressionPrompt(prompts: Record<string, string>): { prompt: string; alternatives: Record<string, string> } {
  const entries = ['conversation', 'preflight', 'toolCalls'].flatMap((key) => (prompts[key]?.trim() ? [[key, prompts[key]] as const] : []));
  const custom = entries.filter(([, value]) => value !== CODEX_COMPACTION_PROMPT);
  return {
    prompt: prompts.prompt?.trim() ? prompts.prompt : (custom[0]?.[1] ?? entries[0]?.[1] ?? CODEX_COMPACTION_PROMPT),
    alternatives: Object.fromEntries(entries),
  };
}
