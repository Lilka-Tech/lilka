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

export const BehaviorHookKeySchema = z.enum(['memory-extraction', 'self-improvement']);
export type BehaviorHookKey = z.infer<typeof BehaviorHookKeySchema>;

export const HookHandlerTypeSchema = z.enum(['agency', 'command', 'mcp_tool']);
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
};

export const NATIVE_HOOK_CATALOG: Array<{
  nativeKey: string;
  event: LifecycleHookEvent;
  name: string;
  description: string;
  defaultMatcher?: string;
  supportsMatcher: boolean;
  uiOnly?: boolean;
}> = [
  { nativeKey: 'codex.session-start', event: 'SessionStart', name: 'Session start', description: 'Runs when a chat session starts or resumes.', defaultMatcher: 'startup|resume', supportsMatcher: true },
  { nativeKey: 'codex.session-end', event: 'SessionEnd', name: 'Session end', description: 'Runs when the main conversation thread ends.', supportsMatcher: true },
  { nativeKey: 'codex.user-prompt-submit', event: 'UserPromptSubmit', name: 'User prompt submit', description: 'Runs when the user submits a message.', supportsMatcher: false },
  { nativeKey: 'codex.pre-tool-use', event: 'PreToolUse', name: 'Pre tool use', description: 'Runs before a tool call executes.', defaultMatcher: 'Bash', supportsMatcher: true },
  { nativeKey: 'codex.post-tool-use', event: 'PostToolUse', name: 'Post tool use', description: 'Runs after a tool call completes.', defaultMatcher: 'Bash|Write|Edit', supportsMatcher: true },
  { nativeKey: 'codex.permission-request', event: 'PermissionRequest', name: 'Permission request', description: 'Runs when a tool requests approval.', defaultMatcher: 'Bash', supportsMatcher: true },
  { nativeKey: 'codex.pre-compact', event: 'PreCompact', name: 'Pre compact', description: 'Runs before context compaction.', defaultMatcher: 'auto', supportsMatcher: true },
  { nativeKey: 'codex.post-compact', event: 'PostCompact', name: 'Post compact', description: 'Runs after context compaction.', defaultMatcher: 'auto', supportsMatcher: true },
  { nativeKey: 'codex.stop', event: 'Stop', name: 'Stop', description: 'Runs when an agent turn completes.', supportsMatcher: false },
  { nativeKey: 'codex.interrupt', event: 'Interrupt', name: 'Interrupt', description: 'Runs when the user interrupts an active turn.', supportsMatcher: false },
  { nativeKey: 'codex.subagent-start', event: 'SubagentStart', name: 'Subagent start', description: 'Runs when a subagent session starts.', supportsMatcher: true },
  { nativeKey: 'codex.subagent-stop', event: 'SubagentStop', name: 'Subagent stop', description: 'Runs when a subagent session stops.', supportsMatcher: true },
  {
    nativeKey: 'lilka.computer-history-batch',
    event: 'ComputerHistoryBatch',
    name: 'Computer History batch',
    description: 'Managed separately via Computer History settings. This hook is read-only in Behaviors.',
    supportsMatcher: false,
    uiOnly: true,
  },
];

export const HOOKABLE_BEHAVIOR_KEYS: BehaviorHookKey[] = ['memory-extraction', 'self-improvement'];
