import type { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { UUID } from '@/server/shared/types/uuid';

export abstract class CommandContract {
  abstract queryCommandById(projectId: UUID, id: UUID): Promise<CommandEntity>;
  abstract queryCommands(projectId: UUID): Promise<CommandEntity[]>;
}
