import { describe, expect, it, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { historyAccessibilityPolicy, historyAccessibilityText, historyAccessibilityTextCapture } from '@/client/lilka/electron/history-accessibility-policy';
import { historyLinuxContext } from '@/client/lilka/electron/history-linux-context';
import { browserOrigin, historyMacBrowserOrigin } from '@/client/lilka/electron/history-mac-browser-context';
import { isFrontmostOwnedWindow, isLilkaCaptureContext } from '@/client/lilka/electron/history-mac-context';
import { historyMacDocumentPath } from '@/client/lilka/electron/history-mac-document';
import { HistorySegmentBuffer } from '@/client/lilka/electron/history-segment-buffer';
import { historyWindowsContext } from '@/client/lilka/electron/history-windows-context';
import type { CapturedHistory } from '@/server/lilka/memories/domain/services/history.service';
import { buildLinuxAccessibilityScript, LinuxAccessibilityProvider } from '@/server/shared/accessibility/linux-accessibility.provider';
import { buildPowerShellScript, WindowsAccessibilityProvider } from '@/server/shared/accessibility/windows-accessibility.provider';

describe('history-segment-buffer', () => {
  const event = (sequence: number, seconds = sequence): CapturedHistory => ({
    deviceId: randomUUID(),
    policyVersion: 1,
    sessionId: randomUUID(),
    sequence,
    observedAt: new Date(seconds * 1000).toISOString(),
    localDate: '1970-01-01',
    appId: 'fixture',
    title: 'Fixture',
    text: `Evidence ${sequence}`,
    accessibilityAvailable: true,
  });

  it('batches until the configured interval and retries identical immutable content', async () => {
    const buffer = new HistorySegmentBuffer();
    buffer.authorize('principal', 'device', 1);
    const first = event(0);
    expect(buffer.append(first, 0, 300)).toBe(true);
    first.text = 'Mutated by caller';
    expect(buffer.append(event(1), 15000, 300)).toBe(true);
    expect(buffer.due(299999, 300)).toBe(false);
    expect(buffer.due(300000, 300)).toBe(true);
    const bodies: string[] = [];
    expect(
      await buffer.flush(async (events) => {
        bodies.push(JSON.stringify(events));
        return false;
      }),
    ).toBe(false);
    expect(buffer.size).toBe(2);
    expect(
      await buffer.flush(async (events) => {
        bodies.push(JSON.stringify(events));
        return true;
      }),
    ).toBe(true);
    expect(bodies[0]).toBe(bodies[1]);
    expect(bodies[0]).not.toContain('Mutated by caller');
    expect(buffer.size).toBe(0);
  });

  it('bounds count, aggregate bytes and observed interval', () => {
    const buffer = new HistorySegmentBuffer(2048, 2);
    expect(buffer.append(event(0), 0, 300)).toBe(true);
    expect(buffer.append(event(1, 301), 1, 300)).toBe(false);
    expect(buffer.append({ ...event(1), text: 'x'.repeat(2048) }, 1, 300)).toBe(false);
    expect(buffer.append(event(1), 1, 300)).toBe(true);
    expect(buffer.append(event(2), 2, 300)).toBe(false);
  });

  it('discards pending content on policy or principal change and ignores stale acknowledgments', async () => {
    const buffer = new HistorySegmentBuffer();
    buffer.authorize('A', 'device', 1);
    buffer.append(event(0), 0, 300);
    let resolve!: (accepted: boolean) => void;
    const send = mock(
      () =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    const first = buffer.flush(send);
    const repeated = buffer.flush(send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(buffer.authorize('B', 'device', 1)).toBe(true);
    expect(buffer.size).toBe(0);
    resolve(true);
    expect(await first).toBe(false);
    expect(await repeated).toBe(false);
    expect(buffer.append(event(0), 0, 300)).toBe(true);
    expect(buffer.authorize('B', 'device', 1)).toBe(false);
    expect(buffer.size).toBe(1);
    expect(buffer.authorize('B', 'device', 2)).toBe(true);
    expect(buffer.size).toBe(0);
  });
});

describe('history-self-capture', () => {
  it('excludes packaged and development Lilka independently of the window title', () => {
    expect(isLilkaCaptureContext({ appId: 'com.lilka.app', pid: 20 }, 10)).toBe(true);
    expect(isLilkaCaptureContext({ appId: 'com.github.Electron', pid: 10 }, 10)).toBe(true);
    expect(isLilkaCaptureContext({ appId: 'com.example.editor', pid: 20 }, 10)).toBe(false);
  });

  it('rejects background windows even when they belong to the active application', () => {
    const windows = [
      { kCGWindowNumber: 1, kCGWindowOwnerPID: 99 },
      { kCGWindowNumber: 2, kCGWindowOwnerPID: 10 },
      { kCGWindowNumber: 3, kCGWindowOwnerPID: 10 },
    ];
    expect(isFrontmostOwnedWindow(windows, 10, 2)).toBe(true);
    expect(isFrontmostOwnedWindow(windows, 10, 3)).toBe(false);
    expect(isFrontmostOwnedWindow(windows, 10, 1)).toBe(false);
    expect(isFrontmostOwnedWindow([], 10, 2)).toBe(false);
  });
});

describe('history-accessibility-policy', () => {
  it('does not discard positive password evidence when the selected window title differs', () => {
    const tree = { role: 'window', name: 'old title', actionable: false, children: [{ role: 'securetextfield', actionable: true }] };
    expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree }, 'new title')).toEqual({ sensitive: true, tree: null });
    expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree }, 'old title')).toEqual({ sensitive: true, tree: null });
    const ordinary = { role: 'window', name: 'title', actionable: false };
    expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree: ordinary }, 'title')).toEqual({ sensitive: false, tree: ordinary });
    expect(historyAccessibilityPolicy({ ok: true, source: 'ax', app: 'fixture', tree: ordinary }, 'other')).toEqual({ sensitive: false, tree: null });
    expect(historyAccessibilityPolicy(null, 'title')).toEqual({ sensitive: false, tree: null });
  });

  it('bounds tree text before traversing the remaining content', () => {
    const root = { role: 'window', actionable: false, name: 'root', value: 'value', children: [{ role: 'text', actionable: false, name: 'child' }] };
    expect(historyAccessibilityText(root)).toBe('root\nvalue\nchild');
    expect(historyAccessibilityText(root, 7)).toBe('root\nva');
    const bounded = {
      role: 'text',
      actionable: false,
      name: 'x'.repeat(100_001),
      get children(): never {
        throw new Error('Past text budget');
      },
    };
    expect(historyAccessibilityText(bounded).length).toBe(100_000);
    expect(() => historyAccessibilityText(root, Infinity)).toThrow('budget');
    const unicode = { role: 'text', actionable: false, name: 'a😀b', value: 'later' };
    expect(historyAccessibilityText(unicode, 2)).toBe('a');
    expect(historyAccessibilityText(unicode, 3)).toBe('a😀');
    expect(historyAccessibilityTextCapture(unicode, 2)).toEqual({ text: 'a', limitReached: true });
    expect(historyAccessibilityTextCapture(root).limitReached).toBe(false);
  });
});

describe('history-browser-origin', () => {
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
});

describe('history-linux-accessibility', () => {
  it('fails closed for malformed or interrupted AT-SPI collection and bounds subprocess access', async () => {
    const run = mock(async () => ({ stdout: 'LILKA_AX_UNAVAILABLE', stderr: '' }));
    const provider = new LinuxAccessibilityProvider(run);
    expect((await provider.getTree(undefined, -1)).ok).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(await provider.getTree(undefined, 8)).toMatchObject({ ok: false, error: 'AT-SPI active window unavailable' });
    run.mockImplementation(async () => ({ stdout: 'LILKA_AX_BUDGET_EXCEEDED', stderr: '' }));
    expect(await provider.getTree(undefined, 8)).toMatchObject({ ok: false, coverageIncomplete: true });
    expect(run.mock.calls[0]).toEqual(['/usr/bin/python3', ['-c', buildLinuxAccessibilityScript(undefined, 8)], { timeout: 15000, maxBuffer: 1048576 }]);
    run.mockImplementation(async () => {
      throw new Error('Private native details');
    });
    expect(JSON.stringify(await provider.getTree(undefined, 8))).not.toContain('Private native details');
  });
});

describe('history-linux-context', () => {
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
});

describe('history-mac-document', () => {
  test('requires matching native window identity before and after resolving a document', async () => {
    const expected = { appId: 'synthetic.editor', pid: 123, windowId: 456 };
    let observations = 0,
      changeAt = 99,
      executions = 0;
    const dependencies = {
      context: async () => (++observations >= changeAt ? { ...expected, windowId: 789 } : expected),
      run: (async (_file: string, args: string[], options: any) => {
        executions++;
        expect(args.slice(-2)).toEqual(['123', '456']);
        expect(options.timeout).toBe(5000);
        expect(options.maxBuffer).toBe(16384);
        return { stdout: JSON.stringify('file:///synthetic/document.txt') };
      }) as any,
      resolve: async () => '/synthetic/document.txt',
    };
    expect(await historyMacDocumentPath('window:456:0', expected, dependencies)).toBe('/synthetic/document.txt');
    for (changeAt of [1, 2, 3]) {
      observations = 0;
      expect(await historyMacDocumentPath('window:456:0', expected, dependencies)).toBeNull();
    }
    const before = executions;
    expect(await historyMacDocumentPath('screen:456:0', expected, dependencies)).toBeNull();
    expect(executions).toBe(before);
    observations = 0;
    changeAt = 99;
    expect(
      await historyMacDocumentPath('window:456:0', expected, {
        ...dependencies,
        run: (async () => {
          throw new Error('Permission denied');
        }) as any,
      }),
    ).toBeNull();
    expect(await historyMacDocumentPath('window:456:0', expected, { ...dependencies, run: (async () => ({ stdout: 'null' })) as any })).toBeNull();
  });
});

describe('history-windows-accessibility-budget', () => {
  it('bounds Windows UIA traversal, captures selector output and withholds incomplete tree output', async () => {
    const execute = mock(async (_file: string, _args: string[]) => ({ stdout: 'LILKA_AX_BUDGET_EXCEEDED\r\n', stderr: '' }));
    const provider = new WindowsAccessibilityProvider(execute);
    for (const depth of [-1, 33, NaN, Infinity, 1.5]) {
      expect(() => buildPowerShellScript(undefined, depth)).toThrow('depth');
      expect(await provider.getTree(undefined, depth)).toMatchObject({ ok: false, coverageIncomplete: true });
    }
    expect(execute).not.toHaveBeenCalled();
    expect(await provider.getTree(undefined, 8)).toMatchObject({ ok: false, coverageIncomplete: true });
    const script = execute.mock.calls[0]![1][3]!;
    expect(script).toContain('$hwnd = & { Add-Type');
    expect(script).toContain('[Win32.U]::GetForegroundWindow() }');
    expect(script).toContain('axVisited -ge 2000');
    expect(script).toContain('axCharacters -gt 250000');
    expect(script).toContain('UTF8Encoding');
    expect(script.indexOf('Emit $root 0')).toBeLessThan(script.indexOf('Write-Output "LILKA_AX_V2"'));
  });

  it('marks interrupted Windows UIA output as incomplete rather than image-only availability', async () => {
    for (const details of [{ killed: true }, { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }]) {
      const provider = new WindowsAccessibilityProvider(async () => {
        throw Object.assign(new Error('Synthetic interruption'), details);
      });
      expect(await provider.getTree(undefined, 8)).toMatchObject({ ok: false, coverageIncomplete: true });
    }
  });
});

describe('history-windows-context', () => {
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
});
