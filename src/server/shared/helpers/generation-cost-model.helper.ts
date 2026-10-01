import type { DomainProviderMetadata } from '../types/message-generation.type';

type BillingModelIdentity = { id: string; interactionKind?: string | null };

/** Runtime metadata can select only the explicitly configured content generator. */
export function resolveGenerationCostModel<T extends BillingModelIdentity>(
  primary: T | null | undefined,
  generator: T | null | undefined,
  metadata: DomainProviderMetadata | undefined,
): T | null | undefined {
  const delegation = metadata?.delegatedGeneration;
  if (primary?.interactionKind !== 'choice' || !generator || generator.interactionKind !== 'generative') return primary;
  if (typeof delegation !== 'object' || delegation === null || !('modelId' in delegation) || delegation.modelId !== generator.id) return primary;
  return generator;
}
