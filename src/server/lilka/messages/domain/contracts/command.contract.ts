import type { Result } from '@/server/shared/common/result.helper';

export abstract class CommandContract {
  abstract queryCommandById(id: string): Promise<Result<any>>;
}
