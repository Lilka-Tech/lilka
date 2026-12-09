import type { CodeModeStreamEvent } from '@/server/shared/types/message-generation.type';

/** Reads the code-mode event embedded in a streamed preliminary tool result. */
export function readCodeModeEvent(output: unknown): CodeModeStreamEvent | undefined {
  if (!output || typeof output !== 'object' || !('codeModeEvent' in output)) return undefined;
  const event = (output as { codeModeEvent?: unknown }).codeModeEvent;
  if (!event || typeof event !== 'object') return undefined;
  const type = (event as { type?: unknown }).type;
  return typeof type === 'string' && type.startsWith('code-mode-') ? (event as CodeModeStreamEvent) : undefined;
}

/** Nested events inherit the tool call that started the execution when the runtime did not tag them. */
export function withCodeModeParent(event: CodeModeStreamEvent, parentToolCallId: string | undefined): CodeModeStreamEvent {
  return event.parentToolCallId || !parentToolCallId ? event : { ...event, parentToolCallId };
}
