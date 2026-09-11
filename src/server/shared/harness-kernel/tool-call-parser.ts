export type ParsedToolCall = {
  name: string;
  input: Record<string, unknown>;
};

export function parseToolCallsFromModelOutput(output: string): ParsedToolCall[] {
  const calls: ParsedToolCall[] = [];
  for (const block of extractJsonBlocks(output)) {
    calls.push(...parseToolCallsFromJsonValue(block));
  }
  return dedupeToolCalls(calls);
}

function dedupeToolCalls(calls: ParsedToolCall[]): ParsedToolCall[] {
  const seen = new Set<string>();
  return calls.filter((call) => {
    const key = `${call.name}:${JSON.stringify(call.input)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function extractJsonBlocks(text: string): unknown[] {
  const blocks: unknown[] = [];
  const fenced = text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi);
  for (const match of fenced) {
    try {
      blocks.push(JSON.parse(match[1].trim()));
    } catch {
      /* ignore malformed fenced json */
    }
  }
  const inline = text.match(/\{[\s\S]*\}/g) ?? [];
  for (const candidate of inline) {
    try {
      blocks.push(JSON.parse(candidate));
    } catch {
      /* ignore malformed inline json */
    }
  }
  return blocks;
}

function parseToolCallsFromJsonValue(value: unknown): ParsedToolCall[] {
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  const rawCalls = Array.isArray(record.toolCalls)
    ? record.toolCalls
    : Array.isArray(record.tool_calls)
      ? record.tool_calls
      : [];
  return rawCalls.flatMap((item) => normalizeToolCall(item)).filter(Boolean) as ParsedToolCall[];
}

function normalizeToolCall(value: unknown): ParsedToolCall | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const name =
    typeof record.name === 'string'
      ? record.name.trim()
      : typeof record.tool === 'string'
        ? record.tool.trim()
        : '';
  if (!name) return null;
  const input = asRecord(record.input ?? record.arguments ?? record.args ?? {});
  return { name, input };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}
