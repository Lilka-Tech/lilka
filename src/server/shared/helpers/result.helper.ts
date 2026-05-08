import type { Result } from '../types/result-helper.type';

export class ResultHelper {
  static async execute<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
    try {
      return [await fn(), null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }
}
