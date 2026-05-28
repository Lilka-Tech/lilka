import type { PackageAgent } from '@/server/lilka/packages/domain/dtos/package.dto';
import type { TransactionContext } from './transaction-context.type';

export type AgentImporterRefs = {
  modelId: string | null;
  skillIds: string[];
};

export abstract class AgentImporterContract {
  abstract importAgent(agent: PackageAgent, ctx: TransactionContext, refs: AgentImporterRefs): Promise<{ id: string }>;
}
