import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { LspRouter } from '@/server/lilka/lsp/inbound/routers/lsp.router';
import { createTestApp, modules } from '../setup';

let app: any;
let lspRouter: LspRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.lsp]));
  lspRouter = app.get(LspRouter);
});

afterAll(async () => {
  await app.close();
});

describe('LspRouter integration', () => {
  it('lists sessions (initially empty)', async () => {
    const sessions = await lspRouter.listSessions();
    expect(sessions).toBeArray();
  });

  it('manages lsp session lifecycle', async () => {
    // Start session
    const session = await lspRouter.startSession({
      rootPath: '/tmp/test-lsp',
      languageId: 'typescript',
    });
    expect(session.sessionId).toBeDefined();

    // List sessions again
    const sessions = await lspRouter.listSessions();
    expect(sessions.some((s) => s.sessionId === session.sessionId)).toBe(true);

    // Send message (doesn't return anything but shouldn't throw)
    await lspRouter.send({
      sessionId: session.sessionId,
      message: { method: 'initialized', params: {} },
    });

    // Subscribe (should return iterator)
    const iterator = lspRouter.subscribe({ sessionId: session.sessionId });
    expect(iterator).toBeDefined();

    // Destroy session
    const deleteResult = await lspRouter.destroySession({ sessionId: session.sessionId });
    expect(deleteResult.success).toBe(true);
    const finalSessions = await lspRouter.listSessions();
    expect(finalSessions.some((s) => s.sessionId === session.sessionId)).toBe(false);
  });
});
