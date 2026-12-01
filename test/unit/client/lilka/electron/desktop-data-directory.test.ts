import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveDesktopDataDirectory } from '@/client/lilka/electron/desktop-data-directory';

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function makeHome(): string {
  const home = mkdtempSync(path.join(tmpdir(), 'lilka-desktop-home-'));
  temporaryDirectories.push(home);
  return home;
}

test('uses the unified config root for a new installation', () => {
  const home = makeHome();
  expect(resolveDesktopDataDirectory('', home)).toBe(path.join(home, '.config', 'lilkatech', 'lilka'));
});

test('keeps an existing installation in ~/.lilka', () => {
  const home = makeHome();
  mkdirSync(path.join(home, '.lilka'));
  expect(resolveDesktopDataDirectory('', home)).toBe(path.join(home, '.lilka'));
});

test('prefers the unified config root when both exist', () => {
  const home = makeHome();
  mkdirSync(path.join(home, '.lilka'));
  mkdirSync(path.join(home, '.config', 'lilkatech', 'lilka'), { recursive: true });
  expect(resolveDesktopDataDirectory('', home)).toBe(path.join(home, '.config', 'lilkatech', 'lilka'));
});

test('isolates only explicit absolute overrides', () => {
  const home = makeHome();
  mkdirSync(path.join(home, '.lilka'));
  expect(resolveDesktopDataDirectory('/tmp/lilka-validation/profile', home)).toBe('/tmp/lilka-validation/profile');
  expect(() => resolveDesktopDataDirectory('relative', home)).toThrow('absolute path');
});
