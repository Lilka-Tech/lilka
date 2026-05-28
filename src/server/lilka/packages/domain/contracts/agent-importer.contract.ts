import type { PackageAgent } from '@/server/lilka/packages/domain/types/package.types';
import type { TransactionContext } from './transaction-context.type';

export type AgentImporterRefs = {
  modelId: string | null;
  skillIds: string[];
};

export abstract class AgentImporterContract {
  abstract importAgent(agent: PackageAgent, ctx: TransactionContext, refs: AgentImporterRefs): Promise<{ id: string }>;
}
