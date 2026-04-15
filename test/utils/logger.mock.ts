import { mock } from 'bun:test';

/**
 * Creates a mock PinoLogger instance for use in unit tests.
 *
 * After the nestjs-pino migration, every service/repo/adapter constructor
 * takes PinoLogger as its first parameter. Use this helper to satisfy that
 * requirement without pulling in the real logger.
 */
export const createPinoLoggerMock = () => ({
  setContext: mock(() => {}),
  info: mock(() => {}),
  log: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
  trace: mock(() => {}),
  fatal: mock(() => {}),
});
