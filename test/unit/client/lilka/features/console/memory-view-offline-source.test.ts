import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Console private memory offline access', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/client/lilka/features/console/views/MemoryView/MemoryView.tsx'), 'utf8');

  it('keeps the private memory detail ready without requiring a connected account', () => {
    expect(source).toContain('scopeType={MemoryScopeType.USER}');
    expect(source).toMatch(/scopeType=\{MemoryScopeType\.USER\}[\s\S]*?scopeId=\{null\}[\s\S]*?ready\s/);
    expect(source).not.toContain('ready={auth.isAuthenticated && !auth.isMockAuth}');
  });

  it('explains local private memory instead of claiming sign-in is required', () => {
    // The offline/local case surfaces a reassuring message via i18n (no hardcoded sign-in requirement).
    expect(source).toContain("uiText('console.local.profile.private.memory.available.on.this.device.connect.a530a9')");
    expect(source).not.toContain('Entre com uma conta Lilka para ler');
  });
});
