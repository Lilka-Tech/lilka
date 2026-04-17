import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { TerminalRouter } from '@/server/lilka/terminal/inbound/routers/terminal.router';
import { createTestApp, modules } from '../setup';

let app: any;
let terminalRouter: TerminalRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.terminal]));
  terminalRouter = app.get(TerminalRouter);
});

afterAll(async () => {
  await app.close();
});

describe('TerminalRouter integration', () => {
  let sessionId: string;

  it('manages terminal session lifecycle through router', async () => {
    // Create session
    const session = await terminalRouter.createSession({
      cols: 80,
      rows: 24,
      cwd: process.cwd(),
    });
    expect(session.id).toBeDefined();
    sessionId = session.id;

    // List sessions
    const sessions = await terminalRouter.listSessions();
    expect(sessions.some((s) => s.id === sessionId)).toBe(true);

    // Write input (doesn't return anything)
    await terminalRouter.write({
      sessionId,
      data: 'ls\n',
    });

    // Resize
    await terminalRouter.resize({
      sessionId,
      cols: 100,
      rows: 30,
    });

    // Subscribe (async generator)
    const result = terminalRouter.subscribe({ sessionId });
    expect(result).toBeDefined();

    // Destroy
    const deleteResult = await terminalRouter.destroySession({ sessionId });
    expect(deleteResult.success).toBe(true);
    const finalSessions = await terminalRouter.listSessions();
    expect(finalSessions.some((s) => s.id === sessionId)).toBe(false);
  });
});
