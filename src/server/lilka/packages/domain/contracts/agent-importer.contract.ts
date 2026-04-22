import type { PackageAgent } from '../types/package.types';
import type { TransactionContext } from './transaction-context.type';

export interface AgentImporterRefs {
  /** Resolved by caller from `PackageRepository.findModelByNameWithProvider`. */
  modelId: string | null;
  /** Resolved by caller from the skill-name → new-id map. */
  skillIds: string[];
}

/**
 * Port to persist a `PackageAgent` plus its tool permissions. The tool
 * lookup (name → id) happens **inside** the adapter because tool
 * permissions are co-owned by the agent (one join row per agent/tool).
 * The adapter depends on `PackageRepository.findToolByName` via the
 * `ToolLookupContract` to avoid reaching into another module's repo
 * directly.
 */
export abstract class AgentImporterContract {
  abstract importAgent(agent: PackageAgent, ctx: TransactionContext, refs: AgentImporterRefs): Promise<{ id: string }>;
}
