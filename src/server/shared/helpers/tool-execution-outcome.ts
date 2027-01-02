/** Classify explicit execution failure without interpreting domain values or prose.
 * `success:false` or `ok:false` alone may be a normal domain answer.
 * Transport acknowledgements must not replace the actual tool result.
 */
export function toolExecutionFailureCode(output: unknown): string | null {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return null;
  const value = output as Record<string, unknown>;
  const nestedError = value.error && typeof value.error === 'object' ? (value.error as Record<string, unknown>) : null;
  const hasError = typeof value.error === 'string' && value.error.trim().length > 0;
  const isBareErrorEnvelope = hasError && value.success !== true && value.ok !== true && !('tools' in value) && !('results' in value) && !('items' in value);
  const explicitFailure =
    value.isError === true ||
    isBareErrorEnvelope ||
    (value.ok === false && (typeof value.errorCode === 'string' || (hasError && typeof value.code === 'string'))) ||
    (value.success === false && (hasError || typeof value.code === 'string' || typeof nestedError?.code === 'string')) ||
    (typeof value.exitCode === 'number' && value.exitCode !== 0);
  if (!explicitFailure) return null;
  const code = value.errorCode ?? value.code ?? nestedError?.code;
  return typeof code === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(code) ? code : 'TOOL_EXECUTION_FAILED';
}

function asOutcomeRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function hasHarnessSpecificErrorCode(record: Record<string, unknown>): boolean {
  const code = record.errorCode ?? record.code;
  return typeof code === 'string' && code.length > 0 && code !== 'TOOL_EXECUTION_FAILED';
}

function isDirectNonZeroCommandExit(record: Record<string, unknown>): boolean {
  if (typeof record.exitCode !== 'number' || !Number.isFinite(record.exitCode) || record.exitCode === 0) return false;
  if (record.timedOut === true || record.isError === true) return false;
  return !hasHarnessSpecificErrorCode(record);
}

/**
 * Returns true when a tool output or trace failure payload represents a subprocess
 * returning a non-zero exit code (e.g. red TDD tests or compiler errors) rather than
 * a harness/tool-contract failure (validation, permission, not-found, timeout).
 */
export function isNonZeroCommandExitPayload(value: unknown): boolean {
  const record = asOutcomeRecord(value);
  if (!record || hasHarnessSpecificErrorCode(record) || record.timedOut === true) return false;
  if (isDirectNonZeroCommandExit(record)) return true;
  const nestedOutput = asOutcomeRecord(record.output);
  if (nestedOutput && isDirectNonZeroCommandExit(nestedOutput)) return true;
  const nestedResult = asOutcomeRecord(record.result);
  return nestedResult ? isDirectNonZeroCommandExit(nestedResult) : false;
}
