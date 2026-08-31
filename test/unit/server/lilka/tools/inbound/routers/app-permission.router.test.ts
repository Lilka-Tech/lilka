import { describe, expect, it } from 'bun:test';
import { AppPermissionRouter } from '@/server/lilka/tools/inbound/routers/app-permission.router';
import { AppPermissionPolicy, type PermissionStore } from '@/server/lilka/tools/outbound/tools/system/computer-use/permissions/app-permission.policy';

class MemoryStore implements PermissionStore {
  private apps: string[] = [];
  readAllowList() {
    return [...this.apps];
  }
  writeAllowList(apps: string[]) {
    this.apps = [...apps];
  }
}

const noopLogger = { info: () => {}, debug: () => {}, error: () => {} } as unknown as import('nestjs-pino').PinoLogger;

function makeRouter() {
  const policy = new AppPermissionPolicy(new MemoryStore());
  return { router: new AppPermissionRouter(noopLogger, policy), policy };
}

describe('AppPermissionRouter', () => {
  it('lists an empty allow-list initially', async () => {
    const { router } = makeRouter();
    expect(await router.listAppPermissions()).toEqual({ alwaysAllowed: [] });
  });

  it('always-allows an app and reflects it in the list', async () => {
    const { router } = makeRouter();
    const result = await router.alwaysAllowApp({ appName: 'Safari' });
    expect(result.granted).toBe(true);
    expect(result.alwaysAllowed).toEqual(['Safari']);
    expect(await router.listAppPermissions()).toEqual({ alwaysAllowed: ['Safari'] });
  });

  it('refuses to allow a blocked app', async () => {
    const { router } = makeRouter();
    const result = await router.alwaysAllowApp({ appName: 'Terminal' });
    expect(result.granted).toBe(false);
    expect(result.reason).toBe('blocked');
    expect(result.alwaysAllowed).toEqual([]);
  });

  it('revokes an allowed app', async () => {
    const { router } = makeRouter();
    await router.alwaysAllowApp({ appName: 'Calculator' });
    const after = await router.revokeApp({ appName: 'Calculator' });
    expect(after).toEqual({ alwaysAllowed: [] });
  });
});
