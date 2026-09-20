import { z } from 'zod';

/** Codex-aligned lifecycle events supported by Lilka behavior hooks. */
export const LifecycleHookEventSchema = z.enum([
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PermissionRequest',
  'PreCompact',
  'PostCompact',
  'Stop',
  'Interrupt',
  'SubagentStart',
  'SubagentStop',
  'Cron',
  'ComputerHistoryBatch',
]);

export type LifecycleHookEvent = z.infer<typeof LifecycleHookEventSchema>;

export const BehaviorHookKeySchema = z.enum(['memory-extraction', 'self-improvement', 'chronicle', 'session-context', 'turn-enrichment']);
export type BehaviorHookKey = z.infer<typeof BehaviorHookKeySchema>;

export const HookHandlerTypeSchema = z.enum(['agency', 'behavior', 'command', 'mcp_tool']);
export type HookHandlerType = z.infer<typeof HookHandlerTypeSchema>;

export const HookHandlerSchema = z.object({
  type: HookHandlerTypeSchema,
  workflowMode: z.enum(['simple', 'complex']).optional(),
  stepIds: z.array(z.string()).optional(),
  prompt: z.string().max(100_000).optional(),
  command: z.string().max(10_000).optional(),
  commandWindows: z.string().max(10_000).optional(),
  server: z.string().max(200).optional(),
  tool: z.string().max(200).optional(),
  input: z.record(z.string(), z.string()).optional(),
  async: z.boolean().optional(),
  timeoutSec: z.number().int().min(1).max(3600).optional(),
  statusMessage: z.string().max(500).optional(),
  additionalContextLimit: z.number().int().min(0).max(100_000).optional(),
});

export type HookHandler = z.infer<typeof HookHandlerSchema>;

export const BehaviorHookBindingSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  behaviorKey: BehaviorHookKeySchema,
  event: LifecycleHookEventSchema,
  kind: z.enum(['native', 'custom']),
  nativeKey: z.string().max(120).nullable().optional(),
  name: z.string().max(200),
  description: z.string().max(2000),
  enabled: z.boolean(),
  matcher: z.string().max(500).nullable().optional(),
  handlers: z.array(HookHandlerSchema).max(20),
  cronExpression: z.string().max(200).nullable().optional(),
  timezone: z.string().max(200).nullable().optional(),
  sortOrder: z.number().int(),
});

export type BehaviorHookBinding = z.infer<typeof BehaviorHookBindingSchema>;

export type LifecycleHookPayload = {
  hookEvent: LifecycleHookEvent;
  projectId: string;
  agentId?: string;
  behaviorKeys?: BehaviorHookKey[];
  sessionId?: string;
  conversationId?: string;
  messageId?: string;
  cwd?: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  compactionTrigger?: 'manual' | 'auto';
  sessionStartSource?: 'startup' | 'resume' | 'clear' | 'compact';
  subagentType?: string;
  userPrompt?: string;
  model?: string;
  cronExpression?: string;
};

export const NATIVE_HOOK_CATALOG: Array<{
  nativeKey: string;
  event: LifecycleHookEvent;
  name: string;
  description: string;
  uiOnly?: boolean;
}> = [
  { nativeKey: 'codex.session-start', event: 'SessionStart', name: 'Session start', description: 'Fires when a Lilka chat session starts or resumes.' },
  { nativeKey: 'codex.session-end', event: 'SessionEnd', name: 'Session end', description: 'Fires when the main conversation thread ends.' },
  { nativeKey: 'codex.user-prompt-submit', event: 'UserPromptSubmit', name: 'User prompt submit', description: 'Fires when the user submits a message.' },
  { nativeKey: 'codex.pre-tool-use', event: 'PreToolUse', name: 'Pre tool use', description: 'Fires before any tool call executes.' },
  { nativeKey: 'codex.post-tool-use', event: 'PostToolUse', name: 'Post tool use', description: 'Fires after any tool call completes.' },
  { nativeKey: 'codex.permission-request', event: 'PermissionRequest', name: 'Permission request', description: 'Fires when a tool requests approval.' },
  { nativeKey: 'codex.pre-compact', event: 'PreCompact', name: 'Pre compact', description: 'Fires before context compaction.' },
  { nativeKey: 'codex.post-compact', event: 'PostCompact', name: 'Post compact', description: 'Fires after context compaction.' },
  { nativeKey: 'codex.stop', event: 'Stop', name: 'Stop', description: 'Fires when an agent turn completes.' },
  { nativeKey: 'codex.interrupt', event: 'Interrupt', name: 'Interrupt', description: 'Fires when the user interrupts an active turn.' },
  { nativeKey: 'codex.subagent-start', event: 'SubagentStart', name: 'Subagent start', description: 'Fires when a subagent session starts.' },
  { nativeKey: 'codex.subagent-stop', event: 'SubagentStop', name: 'Subagent stop', description: 'Fires when a subagent session stops.' },
  { nativeKey: 'codex.cron', event: 'Cron', name: 'Cron', description: 'Fires on the configured schedule.' },
  {
    nativeKey: 'lilka.computer-history-batch',
    event: 'ComputerHistoryBatch',
    name: 'Computer History batch',
    description: 'Managed separately via Computer History settings. This hook is read-only in Behaviors.',
    uiOnly: true,
  },
];

export const BEHAVIOR_HOOK_KEYS: BehaviorHookKey[] = ['memory-extraction', 'self-improvement', 'chronicle', 'session-context', 'turn-enrichment'];

/** Hooks that may run synchronously on the conversation hot path (command / mcp_tool only). */
export const PRE_CONTEXT_HOOK_BEHAVIOR_KEYS: BehaviorHookKey[] = ['turn-enrichment'];

/** Behaviors whose hooks dispatch the owned agency directly (no shell command). */
export const HOOKABLE_BEHAVIOR_KEYS: BehaviorHookKey[] = ['memory-extraction', 'self-improvement', 'chronicle'];
