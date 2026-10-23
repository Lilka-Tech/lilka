import { AgentIoProfileSchema } from './agent-io-profile.schema';
import { validateRegisteredOutputEnvelope } from './output-contracts.registry';

export type SpecializedConsumerAcceptance =
  | { ok: true; envelope: Record<string, unknown>; contract: { id: string; version: number } }
  | { ok: false; code: string; message: string };

/**
 * Validates wire output from a specialized agent before a typed consumer (memory curation, agency handoff, UI renderer) applies it.
 */
export function acceptSpecializedOutputForConsumer(ioProfile: unknown, wireText: string): SpecializedConsumerAcceptance {
  const parsed = AgentIoProfileSchema.safeParse(ioProfile);
  if (!parsed.success || !parsed.data.outputContract) {
    return { ok: false, code: 'SPECIALIZED_CONSUMER_NO_CONTRACT', message: 'Agent has no declared output contract' };
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(wireText);
  } catch {
    return { ok: false, code: 'SPECIALIZED_CONSUMER_NOT_JSON', message: 'Expected JSON envelope on the wire' };
  }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return { ok: false, code: 'SPECIALIZED_CONSUMER_INVALID_ENVELOPE', message: 'Envelope must be an object' };
  }
  const validation = validateRegisteredOutputEnvelope(parsed.data.outputContract, envelope);
  if (!validation.ok) {
    return { ok: false, code: 'SPECIALIZED_CONSUMER_SCHEMA_REJECTED', message: validation.message };
  }
  return { ok: true, envelope: envelope as Record<string, unknown>, contract: parsed.data.outputContract };
}
