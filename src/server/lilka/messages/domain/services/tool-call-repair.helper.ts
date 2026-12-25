import type { LanguageModelV3ToolCall } from '@ai-sdk/provider';
import type { ToolCallRepairFunction, ToolSet } from 'ai';

export type ToolCallRepairOptions<Tools extends ToolSet = ToolSet> = Parameters<ToolCallRepairFunction<Tools>>[0];

const DISCOVERY_PROXY_TOOL_NAME = 'execute_tools';
const TOP_LEVEL_DISCOVERY_TOOLS = new Set(['list_tools', 'search_tools', DISCOVERY_PROXY_TOOL_NAME]);
const VALID_TOOL_SLUG_RE = /^[a-z][a-z0-9_.:-]*$/;

function isProxyWrappableToolName(name: string): boolean {
  if (TOP_LEVEL_DISCOVERY_TOOLS.has(name)) return false;
  if (Object.hasOwn(Object.prototype, name)) return false;
  return VALID_TOOL_SLUG_RE.test(name);
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseJsonArgsString(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed === null ? {} : asPlainObject(parsed);
  } catch {
    return null;
  }
}

function parseToolCallArgs(rawInput: unknown): Record<string, unknown> | null {
  if (rawInput === undefined || rawInput === null) return {};
  if (typeof rawInput === 'string') return parseJsonArgsString(rawInput);
  return asPlainObject(rawInput);
}

function tryProxyWrapToolCall<Tools extends ToolSet>(toolCall: LanguageModelV3ToolCall, tools: Tools, trimmedName: string): LanguageModelV3ToolCall | null {
  if (!Object.hasOwn(tools, DISCOVERY_PROXY_TOOL_NAME)) return null;
  if (!isProxyWrappableToolName(trimmedName)) return null;
  const parsedArgs = parseToolCallArgs(toolCall.input);
  if (!parsedArgs) return null;
  return {
    ...toolCall,
    toolName: DISCOVERY_PROXY_TOOL_NAME,
    input: JSON.stringify({ name: trimmedName, args: parsedArgs }),
  };
}

/**
 * Repairs model-emitted tool calls in two ways:
 * 1. Trims accidental leading/trailing whitespace when the trimmed name matches an own key in `tools`.
 * 2. Transparently proxy-wraps direct calls to discovered tool slugs into `execute_tools({ name, args })`
 *    when `execute_tools` is available in `tools`, preserving Progressive Discovery permissions & validation.
 */
export function repairWhitespaceToolCall<Tools extends ToolSet>(
  options: Pick<ToolCallRepairOptions<Tools>, 'toolCall' | 'tools'>,
): Promise<LanguageModelV3ToolCall | null> {
  const rawName = options.toolCall.toolName;
  if (typeof rawName !== 'string' || !options.tools) return Promise.resolve(null);
  const trimmed = rawName.trim();
  if (!trimmed) return Promise.resolve(null);

  if (Object.hasOwn(options.tools, trimmed)) {
    return Promise.resolve(trimmed === rawName ? null : { ...options.toolCall, toolName: trimmed });
  }

  return Promise.resolve(tryProxyWrapToolCall(options.toolCall, options.tools, trimmed));
}

export const repairToolCall = repairWhitespaceToolCall;
