import type { Result } from '@/server/shared/types/result-helper.type';
import type { CommandSnapshot } from '../types/command-snapshot.type';

export abstract class CommandContract {
  abstract queryCommandById(id: string): Promise<Result<CommandSnapshot>>;
}
