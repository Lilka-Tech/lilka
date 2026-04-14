/**
 * Result pattern for explicit error handling.
 * [Value, Error] tuple.
 */
export type Result<T, E = Error> = [T | null, E | null];

export class ResultHelper {
  static ok<T>(value: T): Result<T, never> {
    return [value, null];
  }

  static fail<E = Error>(error: E): Result<never, E> {
    return [null, error];
  }

  static isOk<T, E>(result: Result<T, E>): result is [T, null] {
    return result[1] === null;
  }

  static isFail<T, E>(result: Result<T, E>): result is [null, E] {
    return result[1] !== null;
  }

  /**
   * Wraps an async operation in a Result tuple.
   */
  static async wrap<T>(promise: Promise<T>): Promise<Result<T, Error>> {
    try {
      const data = await promise;
      return [data, null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }
}
