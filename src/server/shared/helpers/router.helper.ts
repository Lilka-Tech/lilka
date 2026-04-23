import type { PinoLogger } from 'nestjs-pino';

export class RouterHelper {
  static async executeWithLogs<T>(logger: PinoLogger, logInput: unknown, fn: () => T | Promise<T>): Promise<T> {
    const formattedInput = typeof logInput === 'object' ? JSON.stringify(logInput) : String(logInput);
    logger.info(`input=${formattedInput}`);
    try {
      const result = await fn();
      logger.info('completed');
      return result;
    } catch (error) {
      logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
