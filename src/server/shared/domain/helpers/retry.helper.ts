import { Injectable } from '@nestjs/common';

export interface RetryOptions {
  retries: number;
  initialMs: number;
}

@Injectable()
export class RetryHelper {
  async withBackoff<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= options.retries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (attempt < options.retries) {
          const delay = options.initialMs * 2 ** attempt;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }
    throw lastError;
  }
}
