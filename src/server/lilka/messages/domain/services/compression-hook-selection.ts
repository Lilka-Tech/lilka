import { decodeCompressionHookPayload, encodeCompressionPayload } from '@/server/shared/specialized-agents/context-compression.contract';

export type CompressionHookSelection = {
  systemPrompt?: string;
  taskPrompt?: string;
};

export function encodeCompressionHookResult(summary: string): string {
  return encodeCompressionPayload(summary);
}

export function decodeCompressionHookResult(value: string): string | null {
  return decodeCompressionHookPayload(value)?.summary ?? null;
}

export function encodeCompressionHookSelection(config: Record<string, unknown>): string {
  const systemPrompt = typeof config.systemPrompt === 'string' ? config.systemPrompt : undefined;
  const taskPrompt = typeof config.taskPrompt === 'string' ? config.taskPrompt : undefined;
  return systemPrompt || taskPrompt ? JSON.stringify({ kind: 'compression-selected', systemPrompt, taskPrompt }) : 'compression-selected';
}

export function decodeCompressionHookSelection(value: string): CompressionHookSelection | null {
  if (value === 'compression-selected') return {};
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (parsed.kind !== 'compression-selected') return null;
    return {
      ...(typeof parsed.systemPrompt === 'string' ? { systemPrompt: parsed.systemPrompt } : {}),
      ...(typeof parsed.taskPrompt === 'string' ? { taskPrompt: parsed.taskPrompt } : {}),
    };
  } catch {
    return null;
  }
}
