import { CONTEXT_COMPRESSION_CONTRACT_V1 } from './context-compression.contract';
import { AgentIoProfileSchema } from './agent-io-profile.schema';
import { mapAssistantResponse } from './response-mapping';

/** Turns raw assistant text into the wire format expected by hook consumers when an ioProfile is set. */
export function materializeSpecializedAssistantOutput(ioProfile: unknown, assistantText: string): string {
  const parsed = AgentIoProfileSchema.safeParse(ioProfile);
  if (!parsed.success || !parsed.data.response) return assistantText;
  if (parsed.data.response.source.kind !== 'assistant.content') return assistantText;
  const mapped = mapAssistantResponse(parsed.data, assistantText);
  const contract = parsed.data.outputContract;
  if (contract?.id === 'context-compression' && contract.version === 1) {
    const summary =
      typeof mapped.summary === 'string'
        ? mapped.summary
        : typeof mapped === 'object' && mapped !== null && !Array.isArray(mapped) && typeof (mapped as { summary?: unknown }).summary === 'string'
          ? String((mapped as { summary: string }).summary)
          : typeof mapped === 'object' && mapped !== null && !Array.isArray(mapped) && typeof (mapped as Record<string, unknown>).kind === 'string'
            ? JSON.stringify(mapped)
            : assistantText.trim();
    return JSON.stringify({ kind: CONTEXT_COMPRESSION_CONTRACT_V1, summary });
  }
  return JSON.stringify(mapped);
}
