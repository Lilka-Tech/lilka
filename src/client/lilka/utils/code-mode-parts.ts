/** Nested tool call rendered under the code-mode tool call that produced it. */
export interface CodeModeChildPart {
  id: string;
  name: string;
  input: string;
  out?: string;
  status?: 'running' | 'done' | 'error';
  startedAt?: string;
  completedAt?: string;
  errorMessage?: string;
}

export interface CodeModeParentPart {
  children?: CodeModeChildPart[];
  logs?: string[];
}

const MAX_LOG_ENTRIES = 200;
const MAX_LOG_CHARS = 2000;

/**
 * Folds one persisted or streamed `code-mode-*` part into its parent tool call.
 * Both the live reducer and the transcript hydration use this so replay and
 * streaming render identically.
 */
export function applyCodeModePart(parent: CodeModeParentPart, event: Record<string, unknown>): void {
  const type = typeof event.type === 'string' ? event.type : '';
  if (type === 'code-mode-log') {
    const text = typeof event.text === 'string' ? event.text : '';
    if (!text) return;
    const logs = parent.logs ?? [];
    parent.logs = logs;
    if (logs.length < MAX_LOG_ENTRIES) logs.push(text.slice(0, MAX_LOG_CHARS));
    return;
  }
  const id = typeof event.toolCallId === 'string' ? event.toolCallId : undefined;
  if (!id) return;
  const children = parent.children ?? [];
  parent.children = children;
  let child = children.find((item) => item.id === id);
  const name = typeof event.toolName === 'string' ? event.toolName : 'tool';
  if (type === 'code-mode-tool-call') {
    if (!child) {
      children.push({
        id,
        name,
        input: toText(event.input),
        status: 'running',
        startedAt: typeof event.occurredAt === 'string' ? event.occurredAt : undefined,
      });
    } else {
      child.name = name;
      if (event.input !== undefined) child.input = toText(event.input);
    }
    return;
  }
  if (type === 'code-mode-tool-result') {
    if (!child) {
      child = { id, name, input: '', status: 'running' };
      children.push(child);
    }
    child.status = event.status === 'error' ? 'error' : 'done';
    child.out = event.error !== undefined ? toText(event.error) : event.output !== undefined ? toText(event.output) : '';
    if (typeof event.error === 'string') child.errorMessage = event.error;
    child.completedAt = typeof event.occurredAt === 'string' ? event.occurredAt : undefined;
  }
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
