import { expect, test } from 'bun:test';
import { homedir } from 'node:os';
import path from 'node:path';
import { resolveDesktopDataDirectory } from '@/client/lilka/electron/desktop-data-directory';

test('defaults to the existing installed data directory and isolates only explicit absolute paths', () => {
  expect(resolveDesktopDataDirectory('')).toBe(path.join(homedir(), '.lilka'));
  expect(resolveDesktopDataDirectory('/tmp/lilka-validation/profile')).toBe('/tmp/lilka-validation/profile');
  expect(() => resolveDesktopDataDirectory('relative')).toThrow('absolute path');
});
