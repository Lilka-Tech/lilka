export function resultText(result: unknown): string | undefined {
  if (typeof result === 'string') return result;
  const output = (result as { output?: unknown } | null)?.output;
  return typeof output === 'string' ? output : undefined;
}

export function isUnproductiveResult(result: unknown): boolean {
  const text = resultText(result);
  if (text === undefined) return result === undefined || result === null;
  return !text.trim() || /^(no (matches|results|files|entries)\b|not found\b|0 matches\b)/i.test(text.trim());
}
