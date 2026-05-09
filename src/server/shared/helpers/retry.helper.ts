import { setTimeout } from 'node:timers/promises';
import { InternalServerErrorException } from '@nestjs/common';
import type { Result } from '../types/result-helper.type';
import { DEFAULT_FACTOR, DEFAULT_MAX_RETRIES } from '../types/retry.type';
import type { RetryOptions } from '../types/retry-options.type';
import { ResultHelper } from './result.helper';

export class RetryHelper {
  static async withBackoff<T>(fn: () => T | Promise<T>, options: RetryOptions): Promise<Result<T>> {
    const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    const factor = options.factor ?? DEFAULT_FACTOR;

    for (const attempt of RetryHelper.createAttempts(maxRetries)) {
      const [data, error] = await ResultHelper.execute(fn);

      if (!error) {
        return [data, null];
      }

      if (RetryHelper.isLastAttempt(attempt, maxRetries)) {
        return [null, error];
      }

      await setTimeout(RetryHelper.calculateDelay(options.initialDelayMs, factor, attempt));
    }

    throw new InternalServerErrorException('Retry failed after maximum attempts');
  }

  private static createAttempts(maxRetries: number): number[] {
    const totalAttempts = maxRetries + 1;
    return Array.from({ length: totalAttempts }, (_originalArrayValue, attempt) => attempt);
  }

  private static isLastAttempt(attempt: number, maxRetries: number): boolean {
    return attempt === maxRetries;
  }

  private static calculateDelay(initialDelayMs: number, factor: number, attempt: number): number {
    return initialDelayMs * factor ** attempt;
  }
}
