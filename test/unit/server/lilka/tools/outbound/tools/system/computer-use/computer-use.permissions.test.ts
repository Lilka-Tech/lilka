import { describe, expect, it } from 'bun:test';
import {
  AppPermissionPolicy,
  isBlockedApp,
  type PermissionStore,
} from '@/server/lilka/tools/outbound/tools/system/computer-use/permissions/app-permission.policy';
import { systemPermissionRequirements } from '@/server/lilka/tools/outbound/tools/system/computer-use/permissions/system-permission.check';

class MemoryStore implements PermissionStore {
  private apps: string[] = [];
  readAllowList(): string[] {
    return [...this.apps];
  }
  writeAllowList(apps: string[]): void {
    this.apps = [...apps];
  }
}

describe('isBlockedApp', () => {
  it('blocks terminals, shells, and Lilka itself (case-insensitive substring)', () => {
    expect(isBlockedApp('Terminal')).toBe(true);
    expect(isBlockedApp('iTerm2')).toBe(true);
    expect(isBlockedApp('Windows PowerShell')).toBe(true);
    expect(isBlockedApp('Command Prompt')).toBe(true);
    expect(isBlockedApp('cmd.exe')).toBe(true);
    expect(isBlockedApp('Lilka')).toBe(true);
    expect(isBlockedApp('')).toBe(true);
  });

  it('allows ordinary apps', () => {
    expect(isBlockedApp('Safari')).toBe(false);
    expect(isBlockedApp('Calculator')).toBe(false);
    expect(isBlockedApp('Finder')).toBe(false);
  });
});

describe('AppPermissionPolicy', () => {
  it('requires approval for unknown apps', () => {
    const policy = new AppPermissionPolicy(new MemoryStore());
    expect(policy.check('Safari')).toEqual({ allowed: false, reason: 'needs-approval' });
  });

  it('blocks terminals/Lilka regardless of allow-list', () => {
    const store = new MemoryStore();
    const policy = new AppPermissionPolicy(store);
    expect(policy.alwaysAllow('Terminal')).toBe(false);
    expect(policy.check('Terminal')).toEqual({ allowed: false, reason: 'blocked' });
    expect(store.readAllowList()).toEqual([]);
  });

  it('grants session permission without persisting', () => {
    const store = new MemoryStore();
    const policy = new AppPermissionPolicy(store);
    expect(policy.allowForSession('Safari')).toBe(true);
    expect(policy.check('Safari')).toEqual({ allowed: true, reason: 'session-allowed' });
    expect(store.readAllowList()).toEqual([]);
  });

  it('persists always-allow and matches case-insensitively', () => {
    const store = new MemoryStore();
    const policy = new AppPermissionPolicy(store);
    expect(policy.alwaysAllow('Calculator')).toBe(true);
    expect(store.readAllowList()).toEqual(['Calculator']);
    expect(policy.check('calculator')).toEqual({ allowed: true, reason: 'always-allowed' });
    // A second policy reading the same store still sees it.
    const policy2 = new AppPermissionPolicy(store);
    expect(policy2.check('Calculator').allowed).toBe(true);
  });

  it('does not duplicate an already-allowed app', () => {
    const store = new MemoryStore();
    const policy = new AppPermissionPolicy(store);
    policy.alwaysAllow('Calculator');
    policy.alwaysAllow('calculator');
    expect(store.readAllowList()).toEqual(['Calculator']);
  });

  it('revokes an always-allowed app back to needs-approval', () => {
    const store = new MemoryStore();
    const policy = new AppPermissionPolicy(store);
    policy.alwaysAllow('Calculator');
    policy.revoke('Calculator');
    expect(policy.check('Calculator')).toEqual({ allowed: false, reason: 'needs-approval' });
  });
});

describe('ComputerUseToolsProvider permission gate (computer_open_app)', () => {
  it('returns permissionRequired for an unapproved app and blocked for terminals, without executing', async () => {
    const { ComputerUseToolsProvider } =
      require('@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools') as typeof import('@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools');
    const policy = new AppPermissionPolicy(new MemoryStore());
    const tools = new ComputerUseToolsProvider(undefined, undefined, policy).build();

    const needsApproval = (await tools.computer_open_app.execute!({ name: 'Safari' }, undefined)) as { permissionRequired?: boolean };
    expect(needsApproval.permissionRequired).toBe(true);

    const blocked = (await tools.computer_open_app.execute!({ name: 'Terminal' }, undefined)) as { error?: string };
    expect(blocked.error).toContain('blocked');
  });

  it('allows an app after always-allow is granted', async () => {
    const { ComputerUseToolsProvider } =
      require('@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools') as typeof import('@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools');
    const policy = new AppPermissionPolicy(new MemoryStore());
    policy.alwaysAllow('Safari');
    const tools = new ComputerUseToolsProvider(undefined, undefined, policy).build();
    // check() must report allowed; we don't actually launch Safari here.
    expect(policy.check('Safari').allowed).toBe(true);
    const listing = (await tools.computer_list_app_permissions.execute!({}, undefined)) as { alwaysAllowed: string[] };
    expect(listing.alwaysAllowed).toContain('Safari');
  });
});

describe('systemPermissionRequirements', () => {
  it('lists Screen Recording and Accessibility on macOS', () => {
    const reqs = systemPermissionRequirements('macos');
    expect(reqs.map((r) => r.key).sort()).toEqual(['accessibility', 'screen-recording']);
  });

  it('lists foreground visibility on Windows', () => {
    const reqs = systemPermissionRequirements('windows');
    expect(reqs.map((r) => r.key)).toEqual(['foreground-visibility']);
  });

  it('is empty on unsupported platforms', () => {
    expect(systemPermissionRequirements('unsupported')).toEqual([]);
  });
});
