import { Result } from '../types/result-helper.type';
import { RetryOptions } from '../types/retry-options.type';
import { ResultHelper } from './result.helper';

export class RetryHelper {
  static async withBackoff<T>(fn: () => Promise<Result<T>>, options: RetryOptions): Promise<Result<T>> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= options.retries; attempt++) {
      const [data, error] = await fn();

      if (!error) {
        return ResultHelper.ok(data as T);
      }

      lastError = error;

      if (attempt < options.retries) {
        const delay = options.initialMs * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }

    return ResultHelper.fail(lastError ?? new Error('Retry failed'));
  }
}
