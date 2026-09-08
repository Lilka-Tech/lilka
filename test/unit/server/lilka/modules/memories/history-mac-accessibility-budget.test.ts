import { expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MacAccessibilityProvider, parseAxLines } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider';

it('rejects a malformed versioned tree instead of dropping rows or repairing its hierarchy', async () => {
  const fs = '\u001f';
  const row = (depth: string, name = 'Node') => [depth, 'AXWindow', name, '', 0, 0, 10, 10].join(fs);
  const root = row('0');
  for (const rows of [
    [root, 'broken'],
    [row('1')],
    [root, row('0')],
    [root, row('2')],
    [root, row('1x')],
    [root, row('-1')],
    [root, row('33')],
    [root, row('1', '%ZZ')],
    [root, row('1') + fs + 'extra'],
  ]) {
    const stdout = 'LILKA_AX_V2\n' + rows.join('\n');
    expect(parseAxLines(stdout)).toBeNull();
    const provider = new MacAccessibilityProvider(async () => ({ stdout, stderr: '' }));
    expect(await provider.getTree(undefined, 8)).toMatchObject({ ok: false, coverageIncomplete: true });
  }
});

it('decodes content delimiters once without allowing them to inject tree records', () => {
  const fs = '\u001f';
  const body =
    'LILKA_AX_V2\n' +
    [0, 'AXWindow', 'Title%0A1%1FAXButton%1FForged', 'literal %250A 🧠%0D', 0, 0, 10, 10].join(fs) +
    '\n' +
    [1, 'AXSecureTextField', 'Password', '', 0, 0, 1, 1].join(fs);
  const tree = parseAxLines(body);
  expect(tree?.name).toBe('Title\n1\u001fAXButton\u001fForged');
  expect(tree?.value).toBe('literal %0A 🧠\r');
  expect(tree?.children).toHaveLength(1);
  expect(tree?.children?.[0]?.role).toMatch(/secure/i);
});

it.skipIf(process.platform !== 'darwin')('executes native field encoding on synthetic strings without reading applications', async () => {
  const provider = new MacAccessibilityProvider(async () => ({ stdout: '', stderr: '' }));
  const script =
    (provider as any).buildScript('unused', 8).split('on emit(')[0] +
    'return encodeField("literal %0A" & linefeed & "node" & (ASCII character 31) & return & "🧠")';
  const child = Bun.spawn(['osascript', '-e', script], { stdout: 'pipe', stderr: 'pipe' });
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' });
  expect(stdout.trimEnd()).toBe('literal %250A%0Anode%1F%0D🧠');
});

it('rejects invalid depth before execution and reports bounded native collection as incomplete', async () => {
  const execute = mock(async (_command: string, _options?: { timeout?: number }) => ({ stdout: 'LILKA_AX_BUDGET_EXCEEDED\n', stderr: '' }));
  const provider = new MacAccessibilityProvider(execute);
  for (const depth of [-1, 33, NaN, Infinity, 1.5]) expect((await provider.getTree(undefined, depth)).ok).toBe(false);
  expect(execute).not.toHaveBeenCalled();
  const result = await provider.getTree(undefined, 8);
  expect(result).toMatchObject({ ok: false, coverageIncomplete: true });
  expect(execute.mock.calls[0]?.[0]).toContain('axVisited >= 2000');
  expect(execute.mock.calls[0]?.[0]).toContain('axCharacters > 250000');
});

it.skipIf(process.platform !== 'darwin')('compiles the bounded collector with the native AppleScript compiler without capturing UI', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-history-ax-compile-'));
  try {
    const provider = new MacAccessibilityProvider(async () => ({ stdout: '', stderr: '' }));
    const script = (provider as any).buildScript('first application process whose frontmost is true', 8);
    const child = Bun.spawn(['osacompile', '-o', join(directory, 'collector.scpt'), '-e', script], { stdout: 'pipe', stderr: 'pipe' });
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('does not present interrupted or output-overflow scans as ordinary unavailable accessibility', async () => {
  for (const details of [{ killed: true }, { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }]) {
    const provider = new MacAccessibilityProvider(async () => {
      throw Object.assign(new Error('Fixture failure'), details);
    });
    expect(await provider.getTree(undefined, 8)).toMatchObject({ ok: false, coverageIncomplete: true });
  }
});
