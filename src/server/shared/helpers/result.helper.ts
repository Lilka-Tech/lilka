import type { Result } from '../types/result-helper.type';

export class ResultHelper {
  static ok<T>(value: T): Result<T> {
    return [value, null];
  }

  static fail<T = never>(error: Error | string): Result<T> {
    return [null, error instanceof Error ? error : new Error(error)] as Result<T>;
  }

  static async execute<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
    try {
      return [await fn(), null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }
}
