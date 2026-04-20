import { mock } from 'bun:test';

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
