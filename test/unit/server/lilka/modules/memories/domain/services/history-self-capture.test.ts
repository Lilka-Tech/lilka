import { expect, it } from 'bun:test';
import { isFrontmostOwnedWindow, isLilkaCaptureContext } from '@/client/lilka/electron/history-mac-context';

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
