import { expect, it, mock } from 'bun:test';
import { browserOrigin, historyMacBrowserOrigin } from '@/client/lilka/electron/history-mac-browser-context';

it('retains only HTTP origins and rejects page text, opaque URLs and oversized responses', () => {
  expect(browserOrigin('https://user:secret@EXAMPLE.com/path?token=secret#fragment')).toBe('https://example.com');
  expect(browserOrigin('http://localhost:4567/test')).toBe('http://localhost:4567');
  for (const input of [null, {}, 'example.com', 'file:///private/test', 'data:text/plain,test', 'javascript:alert(1)', 'x'.repeat(4097)])
    expect(browserOrigin(input)).toBeNull();
});

it('uses a bounded read-only native query only for explicitly supported browser identities', async () => {
  const run = mock(async () => ({ stdout: JSON.stringify('https://example.com/private'), stderr: '' }));
  expect(await historyMacBrowserOrigin({ appId: 'unknown.browser', pid: 1 }, run as any)).toBeNull();
  expect(await historyMacBrowserOrigin({ appId: 'com.google.Chrome', pid: -1 }, run as any)).toBeNull();
  expect(run).not.toHaveBeenCalled();
  expect(await historyMacBrowserOrigin({ appId: 'com.google.Chrome', pid: 123 }, run as any)).toBe('https://example.com');
  const [command, args, options] = (run.mock.calls as unknown as [string, string[], object][])[0]!;
  expect(command).toBe('osascript');
  expect(args.slice(-2)).toEqual(['com.google.Chrome', '123']);
  expect(args[3]).toContain('activeTab.url()');
  expect(options).toEqual({ timeout: 5000, maxBuffer: 8192 });
  run.mockImplementationOnce(async () => {
    throw new Error('Automation permission denied');
  });
  expect(await historyMacBrowserOrigin({ appId: 'com.google.Chrome', pid: 123 }, run as any)).toBeNull();
  for (const appId of ['com.apple.Safari', 'company.thebrowser.dia']) {
    expect(await historyMacBrowserOrigin({ appId, pid: 123 }, run as any)).toBe('https://example.com');
    const args = (run.mock.calls as unknown as [string, string[], object][]).at(-1)![1];
    expect(args.slice(-2)).toEqual([appId, '123']);
    expect(args[3]).toContain("argv[0] === 'com.apple.Safari'");
    expect(args[3]).toContain('currentTab.url()');
  }
});
