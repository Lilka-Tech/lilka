import type { Result } from '@/server/shared/types/result-helper.type';
import type { CommandSnapshot } from '../dtos/messages.dto';

export abstract class CommandContract {
  abstract queryCommandById(id: string): Promise<Result<CommandSnapshot>>;
  abstract queryCommands(): Promise<Result<CommandSnapshot[]>>;
}
