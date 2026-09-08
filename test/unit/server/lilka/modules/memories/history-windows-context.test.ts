import { expect, it, mock } from 'bun:test';
import { historyWindowsContext } from '@/client/lilka/electron/history-windows-context';

it('binds a selected handle to a bounded native identity query and fails closed', async () => {
  const run = mock(async () => ({ stdout: JSON.stringify({ appId: 'C:\\Apps\\Editor.exe', pid: 42, windowId: 123 }), stderr: '' }));
  for (const source of ['screen:0:0', 'window:0:0', 'window:9007199254740993:0', 'window:123;evil:0']) {
    expect(await historyWindowsContext(source, run as any)).toBeNull();
  }
  expect(run).not.toHaveBeenCalled();
  expect(await historyWindowsContext('window:123:0', run as any)).toEqual({ appId: 'c:\\apps\\editor.exe', pid: 42, windowId: 123 });
  const [command, args, options] = (run.mock.calls as unknown as [string, string[], object][])[0]!;
  expect(command).toBe('powershell.exe');
  expect(args[3]).toContain('GetForegroundWindow');
  expect(args[3]).toContain('GetWindowThreadProcessId');
  expect(options).toEqual({ timeout: 5000, maxBuffer: 8192, windowsHide: true });
  for (const value of [null, { windowId: 456, pid: 42, appId: 'C:\\Apps\\Editor.exe' }, { windowId: 123, pid: 0, appId: 'C:\\Apps\\Editor.exe' }]) {
    run.mockImplementationOnce(async () => ({ stdout: JSON.stringify(value), stderr: '' }));
    expect(await historyWindowsContext('window:123:0', run as any)).toBeNull();
  }
  run.mockImplementationOnce(async () => {
    throw new Error('Access denied');
  });
  expect(await historyWindowsContext('window:123:0', run as any)).toBeNull();
});
