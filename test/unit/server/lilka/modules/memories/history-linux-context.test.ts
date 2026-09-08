import { expect, it } from 'bun:test';
import { historyLinuxContext } from '@/client/lilka/electron/history-linux-context';

it('binds X11 metadata and rejects changed or malformed identities', async () => {
  const active = '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2a\n';
  const metadata = '_NET_WM_PID(CARDINAL) = 123\n_NET_WM_NAME(UTF8_STRING) = "Synthetic"\n';
  const lookup = async (outputs: string[], appId = '/usr/bin/fixture') => {
    const calls: unknown[][] = [];
    const result = await historyLinuxContext('window:42:0', {
      sessionType: 'x11',
      executable: async () => appId,
      run: (async (...args: unknown[]) => {
        calls.push(args);
        return { stdout: outputs.shift() ?? '', stderr: '' };
      }) as any,
    });
    return { result, calls };
  };
  const valid = await lookup([active, metadata, active]);
  expect(valid.result).toEqual({ appId: '/usr/bin/fixture', pid: 123, windowId: 42, title: 'Synthetic' });
  expect(valid.calls[0]).toEqual(['/usr/bin/xprop', ['-root', '_NET_ACTIVE_WINDOW'], { timeout: 5000, maxBuffer: 16384 }]);
  expect((await lookup([active, metadata, active.replace('0x2a', '0x2b')])).result).toBeNull();
  expect((await lookup([active, metadata.replace('123', '0'), active])).result).toBeNull();
  expect((await lookup([active, metadata.replace('Synthetic', 'Bad\\nTitle'), active])).result).toBeNull();
  expect((await lookup([active, metadata, active], 'relative/path')).result).toBeNull();
  expect((await lookup(['unavailable'])).calls).toHaveLength(1);
  for (const surface of ['screen:42:0', 'window:0:0', 'window:4294967296:0', 'window:42:0;injected']) {
    expect(
      await historyLinuxContext(surface, {
        sessionType: 'x11',
        run: (() => {
          throw new Error('must not run');
        }) as any,
      }),
    ).toBeNull();
  }
});
