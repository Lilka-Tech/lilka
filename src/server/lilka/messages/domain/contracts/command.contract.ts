import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class CommandContract {
  abstract queryCommandById(id: string): Promise<Result<CommandEntity>>;
}
