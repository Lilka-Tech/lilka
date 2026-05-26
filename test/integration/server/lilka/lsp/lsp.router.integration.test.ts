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
  it('subscribes to lsp and aborts through the tRPC signal', async () => {
    if (!hasTypescriptLanguageServer()) return;

    const abortController = new AbortController();
    const subscription = lspRouter.subscribeLsp(
      {
        rootPath: '/tmp/test-lsp',
        languageId: 'typescript',
      },
      { signal: abortController.signal } as any,
    );
    const next = subscription.next();

    abortController.abort();
    const result = await next;

    expect(result.done).toBe(true);
  });
});
