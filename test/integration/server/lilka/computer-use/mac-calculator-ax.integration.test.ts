import { expect, it } from 'bun:test';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { MacAccessibilityProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider';

/** Explicit local smoke: Calculator must already be open and process authorized. No prompt or actuation. */
it.skipIf(process.platform !== 'darwin' || process.env.LILKA_QA_CALCULATOR_AX !== '1')(
  'collects the real Calculator tree without AppleScript dictionary collisions',
  async () => {
    const result = await new MacAccessibilityProvider(promisify(exec)).getTree('Calculator', 6);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.tree.role).toBe('window');
      expect(result.tree.children?.length).toBeGreaterThan(0);
    }
  },
  20000,
);
