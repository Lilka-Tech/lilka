import type { PackageCommand } from '@/server/lilka/packages/domain/dtos/package.dto';
import type { TransactionContext } from './transaction-context.type';

export abstract class CommandImporterContract {
  abstract importCommand(command: PackageCommand, ctx: TransactionContext, refs: { agentId: string }): Promise<{ id: string }>;
}
