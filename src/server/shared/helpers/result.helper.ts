import type { Result } from '../types/result-helper.type';

export class ResultHelper {
  static ok<T>(value: T): Result<T, never> {
    return [value, null];
  }

  static fail<E = Error>(error: E): Result<never, E> {
    return [null, error];
  }

  static async execute<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
    try {
      return [await fn(), null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }

  static async wrap<T>(promise: Promise<T>): Promise<Result<T>> {
    try {
      return [await promise, null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }
}
