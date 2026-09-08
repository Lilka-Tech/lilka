import { expect, it, mock } from 'bun:test';
import {
  buildPowerShellScript,
  WindowsAccessibilityProvider,
} from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/windows-accessibility.provider';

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
