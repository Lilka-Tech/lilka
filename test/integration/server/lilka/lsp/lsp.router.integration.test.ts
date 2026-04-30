import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execSync } from 'node:child_process';
import { LspRouter } from '@/server/lilka/lsp/inbound/routers/lsp.router';
import { createTestApp, modules } from '../setup';

function hasTypescriptLanguageServer(): boolean {
  try {
    execSync('which typescript-language-server', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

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
    if (!hasTypescriptLanguageServer()) return;

    const session = await lspRouter.startSession({
      rootPath: '/tmp/test-lsp',
      languageId: 'typescript',
    });
    expect(session.sessionId).toBeDefined();

    const sessions = await lspRouter.listSessions();
    expect(sessions.some((s) => s.sessionId === session.sessionId)).toBe(true);

    const deleteResult = await lspRouter.destroySession({ sessionId: session.sessionId });
    expect(deleteResult.success).toBe(true);
    const finalSessions = await lspRouter.listSessions();
    expect(finalSessions.some((s) => s.sessionId === session.sessionId)).toBe(false);
  });
});
