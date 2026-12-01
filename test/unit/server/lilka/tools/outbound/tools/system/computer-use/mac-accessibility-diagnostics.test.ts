import { expect, it } from 'bun:test';
import { MacAccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider';

it('reports timeout with bounded diagnostics and never leaks the AppleScript command', async () => {
  const provider = new MacAccessibilityProvider(async (command, options) => {
    expect(command.startsWith('exec osascript -e')).toBe(true);
    expect(options?.timeout).toBe(15000);
    throw Object.assign(new Error('osascript secret command'), { killed: true });
  });
  const result = await provider.getTree('Calculator', 3);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.errorCode).toBe('AX_TIMEOUT');
    expect(result.error).not.toContain('secret');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  }
});
it('does not infer permission denial from an empty window result', async () => {
  const result = await new MacAccessibilityProvider(async () => ({ stdout: '', stderr: '' })).getTree('Calculator', 3);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.errorCode).toBe('AX_NO_WINDOW');
    expect(result.error).not.toContain('not granted');
  }
});
it('still returns a real normalized tree for valid collection', async () => {
  const result = await new MacAccessibilityProvider(async () => ({
    stdout: '0\u001fAXWindow\u001fCalculator\u001f\u001f0\u001f0\u001f100\u001f100\n',
    stderr: '',
  })).getTree('Calculator', 3);
  expect(result.ok).toBe(true);
});
