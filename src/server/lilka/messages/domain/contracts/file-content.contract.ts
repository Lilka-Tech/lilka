import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class FileContentContract {
  abstract readText(path: string): Promise<Result<string>>;
}
