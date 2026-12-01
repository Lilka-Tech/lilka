/** Classify explicit execution failure without interpreting domain values or prose.
 * `success:false` or `ok:false` alone may be a normal domain answer.
 * Transport acknowledgements must not replace the actual tool result.
 */
export function toolExecutionFailureCode(output: unknown): string | null {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return null;
  const value = output as Record<string, unknown>;
  const nestedError = value.error && typeof value.error === 'object' ? (value.error as Record<string, unknown>) : null;
  const hasError = typeof value.error === 'string' && value.error.trim().length > 0;
  const explicitFailure =
    value.isError === true ||
    (value.ok === false && (typeof value.errorCode === 'string' || (hasError && typeof value.code === 'string'))) ||
    (value.success === false && (hasError || typeof value.code === 'string' || typeof nestedError?.code === 'string')) ||
    (typeof value.exitCode === 'number' && value.exitCode !== 0);
  if (!explicitFailure) return null;
  const code = value.errorCode ?? value.code ?? nestedError?.code;
  return typeof code === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(code) ? code : 'TOOL_EXECUTION_FAILED';
}
