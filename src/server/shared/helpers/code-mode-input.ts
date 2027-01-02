export const PROXY_EXECUTE_WRAPPER_NAMES = new Set(['execute_tools', 'execute_tool']);

function parseFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function extractExplicitWrapperArgs(record: Record<string, unknown>): Record<string, unknown> | null {
  const candidate = record.args ?? record.arguments ?? record.parameters;
  return candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? (candidate as Record<string, unknown>) : null;
}

function readStringField(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' ? value : undefined;
}

function isWrapperRecord(record: Record<string, unknown>): boolean {
  return typeof record.name === 'string' && PROXY_EXECUTE_WRAPPER_NAMES.has(record.name.trim());
}

function isDirectCodeModePayload(record: Record<string, unknown>): boolean {
  if (record.code_mode === true) return true;
  const rawName = typeof record.name === 'string' ? record.name.trim() : '';
  const isWrapperOrEmpty = rawName.length === 0 || PROXY_EXECUTE_WRAPPER_NAMES.has(rawName);
  return isWrapperOrEmpty && typeof record.code === 'string' && record.code.trim().length > 0;
}

function buildResolvedCodeMode(record: Record<string, unknown>, inheritedTimeout?: number): { code: string; timeoutMs?: number } {
  const nested = extractExplicitWrapperArgs(record);
  const code = readStringField(record, 'code') ?? readStringField(nested, 'code') ?? '';
  const timeoutMs = parseFiniteNumber(nested?.timeoutMs) ?? parseFiniteNumber(record.timeoutMs) ?? inheritedTimeout;
  return { code, timeoutMs };
}

function resolveCodeModeStep(record: Record<string, unknown>, depth: number, inheritedTimeout?: number): { code: string; timeoutMs?: number } | null {
  const timeout = parseFiniteNumber(record.timeoutMs) ?? inheritedTimeout;
  if (isDirectCodeModePayload(record)) return buildResolvedCodeMode(record, timeout);
  if (depth >= 2 || !isWrapperRecord(record)) return null;
  const nested = extractExplicitWrapperArgs(record);
  return nested ? resolveCodeModeStep(nested, depth + 1, timeout) : null;
}

export function resolveCodeModeInput(input: Record<string, unknown> | undefined): { code: string; timeoutMs?: number } | null {
  if (!input || typeof input !== 'object') return null;
  return resolveCodeModeStep(input, 0);
}

export function isExecuteToolsCodeModeInput(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  return resolveCodeModeInput(input as Record<string, unknown>) !== null;
}
