import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { UUID } from '@/server/shared/types/uuid';

export abstract class CommandContract {
  abstract queryCommandById(id: UUID): Promise<CommandEntity>;
  abstract queryCommands(): Promise<CommandEntity[]>;
}
