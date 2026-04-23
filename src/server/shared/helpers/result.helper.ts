import type { PinoLogger } from 'nestjs-pino';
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

  static async executeWithLogs<T>(logger: PinoLogger, logInput: string, fn: () => T | Promise<T>): Promise<Result<T>> {
    logger.info(logInput);
    try {
      const result = await fn();
      logger.info('completed');
      return [result, null];
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      logger.error(`error=${err.message}`);
      return [null, err];
    }
  }
}
