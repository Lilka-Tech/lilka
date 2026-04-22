import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { CommandImporterContract } from '../../domain/contracts/command-importer.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';
import type { PackageCommand } from '../../domain/types/package.types';

@Injectable()
export class CommandImporterAdapter extends CommandImporterContract {
  constructor(private readonly logger: PinoLogger) {
    super();
  }

  async importCommand(command: PackageCommand, ctx: TransactionContext, refs: { agentId: string }): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: command.name, agentId: refs.agentId })}`);
    const commandRepo = ctx.getRepository(CommandEntity);
    const saved = await commandRepo.save(
      commandRepo.create({
        name: command.name,
        description: command.description,
        inputTemplate: command.inputTemplate ?? undefined,
        agent: { id: refs.agentId } as AgentEntity,
      }),
    );
    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }
}
