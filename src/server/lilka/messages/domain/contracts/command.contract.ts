import type { UUID } from 'node:crypto';
import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';

export abstract class CommandContract {
  abstract queryCommandById(id: UUID): Promise<CommandEntity>;
  abstract queryCommands(): Promise<CommandEntity[]>;
}
