import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { PackageCommand } from '@/server/lilka/packages/domain/types/package.types';
import { CommandImporterContract } from '../../domain/contracts/command-importer.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';

@Injectable()
export class CommandImporterAdapter implements CommandImporterContract {
  constructor(private readonly logger: PinoLogger) {}

  async importCommand(command: PackageCommand, ctx: TransactionContext, refs: { agentId: string }): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: command.name, agentId: refs.agentId })}`);
    const commandRepo = ctx.getRepository(CommandEntity);
    const saved = await commandRepo.save(
      commandRepo.create({
        name: command.name,
        description: command.description,
        inputTemplate: command.inputTemplate ?? undefined,
        agentId: refs.agentId as UUID,
      }),
    );
    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }
}
