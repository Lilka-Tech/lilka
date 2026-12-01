import { t as uiText } from '@/client/lilka/i18n';
import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
export type ToolOutputStatus = 'running' | 'done' | 'error' | 'denied';

export function inferToolOutputStatus(output: string | undefined): ToolOutputStatus | undefined {
  if (!output) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return inferPlainTextToolStatus(output);
  }

  if (Array.isArray(parsed)) return 'done';

  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;

    if (record.type === 'tool-output-denied') return 'denied';

    if (typeof record.exitCode === 'number') {
      if (record.timedOut === true) return 'error';
      return record.exitCode === 0 ? 'done' : 'error';
    }

    if (toolExecutionFailureCode(record)) return 'error';

    if (typeof record.error === 'string' && record.error.trim() && !hasSuccessPayload(record)) return 'error';
    if (typeof record.errorText === 'string' && record.errorText.trim() && !hasSuccessPayload(record)) return 'error';

    return 'done';
  }

  return inferPlainTextToolStatus(String(parsed));
}

export function extractStructuredToolErrorMessage(output: string | undefined): string | undefined {
  if (!output?.trim()) return undefined;

  try {
    const parsed = JSON.parse(output) as unknown;
    if (!parsed || typeof parsed !== 'object') return inferPlainTextToolErrorMessage(output);

    const record = parsed as Record<string, unknown>;

    if (record.type === 'tool-output-denied') {
      return typeof record.error === 'string' && record.error.trim() ? record.error.trim() : uiText('chat.tool.output.was.denied.fdae10');
    }

    const explicit = pickExplicitErrorMessage(record);
    if (explicit) return explicit;

    if (typeof record.exitCode === 'number' && record.exitCode !== 0) {
      const shellOutput = typeof record.output === 'string' ? record.output.trim() : undefined;
      return shellOutput || uiText('utils.command.ended.with.exit.code.4027bf', { value0: record.exitCode });
    }

    return undefined;
  } catch {
    return inferPlainTextToolErrorMessage(output);
  }
}

function hasSuccessPayload(record: Record<string, unknown>): boolean {
  return (
    record.result !== undefined ||
    record.data !== undefined ||
    (record.output !== undefined && typeof record.exitCode !== 'number') ||
    record.items !== undefined ||
    record.agents !== undefined ||
    record.models !== undefined
  );
}

function pickExplicitErrorMessage(record: Record<string, unknown>): string | undefined {
  if (record.error && typeof record.error === 'object' && toolExecutionFailureCode(record)) {
    const error = record.error as Record<string, unknown>;
    if (typeof error.message === 'string') return error.message.slice(0, 600);
  }
  for (const key of ['error', 'errorText'] as const) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }

  const message = record.message;
  if (typeof message === 'string' && message.trim() && !hasSuccessPayload(record)) return message.trim();

  return undefined;
}

function inferPlainTextToolStatus(text: string): ToolOutputStatus {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  if (lower.includes('permission denied') || (/\bdenied\b/.test(lower) && lower.includes('tool'))) return 'denied';
  if (/^(error|failed|failure):/i.test(trimmed)) return 'error';
  if (/\b(command not found|enoent)\b/i.test(trimmed)) return 'error';
  return 'done';
}

function inferPlainTextToolErrorMessage(text: string): string | undefined {
  const status = inferPlainTextToolStatus(text);
  return status === 'error' || status === 'denied' ? text.slice(0, 600) : undefined;
}
