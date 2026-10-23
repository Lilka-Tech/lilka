import { CONTEXT_COMPRESSION_CONTRACT_V1 } from './context-compression.contract';
import { AgentIoProfileSchema, type AgentIoProfile } from './agent-io-profile.schema';
import { REGISTERED_OUTPUT_CONTRACTS, validateRegisteredOutputEnvelope } from './output-contracts.registry';
import { mapAssistantResponse, mapToolResultResponse, type ToolResultCandidate } from './response-mapping';

function envelopeKindForContract(contract: { id: string; version: number }): string | undefined {
  return REGISTERED_OUTPUT_CONTRACTS.find((entry) => entry.id === contract.id && entry.version === contract.version)?.envelopeKind;
}

function wrapMappedData(profile: AgentIoProfile, mapped: Record<string, unknown>): string {
  const contract = profile.outputContract;
  if (!contract) return JSON.stringify(mapped);

  const kind = envelopeKindForContract(contract);
  if (contract.id === 'context-compression' && contract.version === 1) {
    const summary =
      typeof mapped.summary === 'string'
        ? mapped.summary
        : typeof mapped.kind === 'string'
          ? JSON.stringify(mapped)
          : JSON.stringify(mapped);
    return JSON.stringify({ kind: CONTEXT_COMPRESSION_CONTRACT_V1, summary });
  }

  const payload = kind ? { kind, ...mapped } : mapped;
  const validation = validateRegisteredOutputEnvelope(contract, payload);
  if (!validation.ok) throw new Error('SPECIALIZED_OUTPUT_ENVELOPE_INVALID');
  return JSON.stringify(payload);
}

/** Turns raw assistant text into the wire format expected by hook consumers when an ioProfile is set. */
export function materializeSpecializedAssistantOutput(ioProfile: unknown, assistantText: string): string {
  const parsed = AgentIoProfileSchema.safeParse(ioProfile);
  if (!parsed.success || !parsed.data.response) return assistantText;
  if (parsed.data.response.source.kind !== 'assistant.content') return assistantText;
  const mapped = mapAssistantResponse(parsed.data, assistantText);
  return wrapMappedData(parsed.data, mapped);
}

export function materializeSpecializedRunOutput(
  ioProfile: unknown,
  input: {
    assistantText: string;
    runId: string;
    inputDigest?: string;
    toolResults?: readonly ToolResultCandidate[];
  },
): string {
  const parsed = AgentIoProfileSchema.safeParse(ioProfile);
  if (!parsed.success || !parsed.data.response) return input.assistantText;

  if (parsed.data.response.source.kind === 'tool.result') {
    const mapped = mapToolResultResponse(parsed.data, input.toolResults ?? [], {
      runId: input.runId,
      inputDigest: input.inputDigest,
    });
    return wrapMappedData(parsed.data, mapped.data);
  }

  return materializeSpecializedAssistantOutput(parsed.data, input.assistantText);
}
