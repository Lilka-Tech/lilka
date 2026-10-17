import { expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveAcpMcpScript } from '@/server/lilka/messages/outbound/adapters/acp-mcp-script-path';

it('finds companion processes after relocation into a packaged runtime', () => {
  const root = mkdtempSync(join(tmpdir(), 'lilka-companions-'));
  try {
    const packaged = join(root, 'messages', 'outbound', 'adapters');
    mkdirSync(packaged, { recursive: true });
    writeFileSync(join(packaged, 'acp-workspace-mcp.js'), '');
    expect(resolveAcpMcpScript('acp-workspace-mcp', root)).toBe(join(packaged, 'acp-workspace-mcp.js'));
    expect(resolveAcpMcpScript('acp-workspace-mcp', packaged)).toBe(join(packaged, 'acp-workspace-mcp.js'));
    expect(resolveAcpMcpScript('source-only', root)).toBe(join(root, 'source-only.ts'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
