import { expect, it, mock } from 'bun:test';
import {
  buildLinuxAccessibilityScript,
  LinuxAccessibilityProvider,
} from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/linux-accessibility.provider';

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
