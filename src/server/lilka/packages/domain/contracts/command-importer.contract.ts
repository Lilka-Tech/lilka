import type { PackageCommand } from '@/server/lilka/packages/domain/types/package.types';
import type { TransactionContext } from './transaction-context.type';

export abstract class CommandImporterContract {
  abstract importCommand(command: PackageCommand, ctx: TransactionContext, refs: { agentId: string }): Promise<{ id: string }>;
}
