import type { AgentImporterRefs, PackageAgent } from '../dtos/package.dto';
import type { TransactionContext } from './transaction-context.type';

export abstract class AgentImporterContract {
  abstract importAgent(agent: PackageAgent, ctx: TransactionContext, refs: AgentImporterRefs): Promise<{ id: string }>;
}
