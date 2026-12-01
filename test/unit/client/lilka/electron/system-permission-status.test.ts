import { describe, expect, it } from 'bun:test';
import { startSystemPermissionBridge } from '@/client/lilka/electron/system-permission-bridge';
import { observeSystemPermissions } from '@/client/lilka/electron/system-permission-status';

describe('desktop permission observation', () => {
  it('observes without requesting consent and preserves each status', () => {
    const prompts: boolean[] = [];
    const result = observeSystemPermissions('darwin', {
      isTrustedAccessibilityClient: (prompt) => {
        prompts.push(prompt);
        return true;
      },
      getMediaAccessStatus: () => 'restricted',
    });
    expect(prompts).toEqual([false]);
    expect(result.capabilities).toEqual({ accessibility: 'granted', 'screen-recording': 'restricted' });
  });
  it('reports unsupported platforms and observation failure truthfully', () => {
    const prefs = {
      isTrustedAccessibilityClient: () => {
        throw new Error('unavailable');
      },
      getMediaAccessStatus: () => 'future-value',
    };
    expect(observeSystemPermissions('darwin', prefs).capabilities).toEqual({ accessibility: 'unknown', 'screen-recording': 'unknown' });
    expect(observeSystemPermissions('linux', prefs).capabilities.accessibility).toBe('unsupported');
  });
  it('requires per-session authentication on its read-only loopback endpoint', async () => {
    const snapshot = observeSystemPermissions('linux', {} as never);
    const bridge = await startSystemPermissionBridge(() => snapshot);
    try {
      const url = `http://${bridge.host}:${bridge.port}/permissions`;
      expect((await fetch(url)).status).toBe(401);
      const response = await fetch(url, { headers: { 'x-lilka-permission-token': bridge.token } });
      expect(await response.json()).toEqual(snapshot);
      expect((await fetch(url, { method: 'POST' })).status).toBe(404);
    } finally {
      bridge.close();
    }
  });
});
