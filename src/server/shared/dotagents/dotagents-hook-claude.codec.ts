import type { HookCondition, HookEventName } from '@/server/shared/hooks';
import { DOTAGENTS_SCHEMA_VERSION, type DotAgentsHookDocument, type DotAgentsHookStep } from './dotagents-schemas';

// biome-ignore-start lint/style/useNamingConvention: Claude hook documents use DotAgents snake_case YAML field names.

export type ClaudeHookDiagnostic = { event: string; matcher?: string; reason: string };

export interface ClaudeHooksToDotAgentsOptions {
  scope?: 'user' | 'project' | 'subproject' | 'agent';
  agent?: string | null;
}

export interface ClaudeHooksImportResult {
  hooks: DotAgentsHookDocument[];
  diagnostics: ClaudeHookDiagnostic[];
}

const CLAUDE_EVENT_TO_HOOK_EVENT = new Map<string, HookEventName>([
  ['SessionStart', 'session_start'],
  ['SessionEnd', 'session_end'],
  ['SessionReset', 'session_reset'],
  ['UserPromptSubmit', 'user_message_before'],
  ['PreToolUse', 'tool_calling_before'],
  ['PostToolUse', 'tool_calling_after'],
  ['Stop', 'agent_message_after'],
  ['SubagentStop', 'subagent_stop'],
  ['PreCompact', 'context_compression_before'],
  ['Compact', 'context_compression_after'],
]);

const TOOL_MATCHER_EVENTS = new Set(['PreToolUse', 'PostToolUse']);
const REGEX_METACHARACTER = /[\\^$.*+?()[\]{}|]/;
const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
const MAX_COMMAND_TIMEOUT_MS = 3_600_000;
const COMMAND_OUTPUT_LIMIT = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function eventKebab(event: string): string {
  return event.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function parseClaudeHooksInput(input: unknown, diagnostics: ClaudeHookDiagnostic[]): Record<string, unknown> {
  let value = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return {};
    try {
      value = JSON.parse(trimmed);
    } catch (error) {
      diagnostics.push({ event: 'hooks', reason: `Invalid JSON input: ${error instanceof Error ? error.message : String(error)}` });
      return {};
    }
  }
  if (!isRecord(value)) {
    if (value !== undefined && value !== null) {
      diagnostics.push({ event: 'hooks', reason: 'Expected a Claude hooks object or its JSON representation.' });
    }
    return {};
  }
  if (isRecord(value.hooks)) return value.hooks;
  // A hooks.json file may contain the event map itself instead of a `hooks` wrapper.
  const looksLikeEventMap = Object.keys(value).some((key) => CLAUDE_EVENT_TO_HOOK_EVENT.has(key) || key === 'Notification');
  return looksLikeEventMap ? value : {};
}

function toTimeoutMs(seconds: unknown): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return DEFAULT_COMMAND_TIMEOUT_MS;
  return Math.min(Math.max(Math.round(seconds * 1000), 1), MAX_COMMAND_TIMEOUT_MS);
}

function toCommandStep(command: string, timeoutSeconds: unknown, stepIndex: number): DotAgentsHookStep {
  return {
    name: `claude-command-${stepIndex}`,
    enabled: true,
    parallel: false,
    on_failure: { kind: 'continue' },
    action: {
      kind: 'command',
      argv: ['sh', '-c', command],
      cwd: 'project',
      timeout_ms: toTimeoutMs(timeoutSeconds),
      output_limit: COMMAND_OUTPUT_LIMIT,
      // Claude Code hooks read the event as JSON on stdin.
      input: '{{event.json}}',
    },
  };
}

/**
 * Translates the `hooks` object of a Claude Code settings.json (or a hooks.json file)
 * into canonical DotAgents hook documents, one document per matcher group.
 */
export function claudeHooksToDotAgents(input: unknown, options: ClaudeHooksToDotAgentsOptions = {}): ClaudeHooksImportResult {
  const diagnostics: ClaudeHookDiagnostic[] = [];
  const hooks: DotAgentsHookDocument[] = [];
  const hooksRecord = parseClaudeHooksInput(input, diagnostics);
  const scope = options.scope ?? 'project';
  const agent = options.agent ?? null;
  const groupCounters = new Map<string, number>();

  for (const [event, rawGroups] of Object.entries(hooksRecord)) {
    const hookEvent = CLAUDE_EVENT_TO_HOOK_EVENT.get(event);
    if (!hookEvent) {
      diagnostics.push({ event, reason: `Claude Code event "${event}" has no DotAgents hook equivalent.` });
      continue;
    }
    if (!Array.isArray(rawGroups)) {
      diagnostics.push({ event, reason: 'Expected an array of matcher groups.' });
      continue;
    }

    for (const rawGroup of rawGroups) {
      const groupIndex = (groupCounters.get(event) ?? 0) + 1;
      groupCounters.set(event, groupIndex);

      if (!isRecord(rawGroup)) {
        diagnostics.push({ event, reason: 'Skipped matcher group that is not an object.' });
        continue;
      }

      const matcher = typeof rawGroup.matcher === 'string' ? rawGroup.matcher.trim() : '';
      const diagnosticBase = matcher ? { event, matcher } : { event };
      const rawEntries = Array.isArray(rawGroup.hooks) ? rawGroup.hooks : [];
      const steps: DotAgentsHookStep[] = [];

      for (const rawEntry of rawEntries) {
        if (!isRecord(rawEntry)) {
          diagnostics.push({ ...diagnosticBase, reason: 'Skipped hook entry that is not an object.' });
          continue;
        }
        const type = typeof rawEntry.type === 'string' ? rawEntry.type : undefined;
        if (type !== undefined && type !== 'command') {
          diagnostics.push({ ...diagnosticBase, reason: `Skipped unsupported hook type "${type}".` });
          continue;
        }
        const command = typeof rawEntry.command === 'string' ? rawEntry.command.trim() : '';
        if (!command) {
          diagnostics.push({ ...diagnosticBase, reason: 'Skipped hook entry with an empty command.' });
          continue;
        }
        steps.push(toCommandStep(command, rawEntry.timeout, steps.length + 1));
      }

      if (steps.length === 0) continue;

      let condition: HookCondition | undefined;
      if (TOOL_MATCHER_EVENTS.has(event) && matcher) {
        if (REGEX_METACHARACTER.test(matcher)) {
          diagnostics.push({
            ...diagnosticBase,
            reason: 'Claude Code matcher is a regular expression; matcher semantics are not translated, so the hook runs for every tool.',
          });
        } else if (matcher.length <= 2_000) {
          condition = { op: 'eq', path: 'tool.name', value: matcher };
        }
      }

      hooks.push({
        schema: DOTAGENTS_SCHEMA_VERSION,
        name: `claude-${eventKebab(event)}-${groupIndex}`,
        description: `Imported from Claude Code ${event} hook${matcher ? ` (matcher: ${matcher})` : ''}.`,
        event: hookEvent,
        scope,
        ...(scope === 'agent' && agent ? { agent } : {}),
        resolution: 'compose',
        enabled: true,
        order: hooks.length,
        ...(condition ? { condition } : {}),
        steps,
      });
    }
  }

  return { hooks, diagnostics };
}

// biome-ignore-end lint/style/useNamingConvention: Claude hook documents use DotAgents snake_case YAML field names.
