import type { Result } from '@/server/shared/helpers/result.helper';

export abstract class CommandContract {
  abstract queryCommandById(id: string): Promise<Result<any>>;
}
