import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { LspManagerService } from '@/server/modules/lilka/lsp/domain/services/lsp-manager.service';

function isLspAvailable(): boolean {
  try {
    const result = spawnSync('typescript-language-server', ['--version'], { stdio: 'ignore' });
    return result.status === 0;
  } catch {
    return false;
  }
}

const lspAvailable = isLspAvailable();

const describeOrSkip = lspAvailable ? describe : describe.skip;

describeOrSkip('LspManagerService', () => {
  let service: LspManagerService;

  beforeEach(() => {
    service = new LspManagerService();
  });

  afterEach(() => {
    service.destroyAll();
  });

  it('should start an LSP session', async () => {
    const session = await service.start({ rootPath: '/tmp', languageId: 'typescript' });
    expect(session.id).toBeDefined();
    expect(session.pid).toBeGreaterThan(0);
    expect(session.rootUri).toContain('file://');
    expect(session.languageId).toBe('typescript');
  });

  it('should list active sessions', async () => {
    await service.start({ rootPath: '/tmp' });
    await service.start({ rootPath: '/tmp' });
    const sessions = service.list();
    expect(sessions).toHaveLength(2);
  });

  it('should destroy a session', async () => {
    const session = await service.start({ rootPath: '/tmp' });
    service.destroy(session.id);
    const sessions = service.list();
    expect(sessions).toHaveLength(0);
  });
});
