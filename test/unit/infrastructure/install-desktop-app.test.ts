import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DEFAULT_MAC_INSTALL_TARGET,
  findBuiltApp,
  parseInstallArgs,
  resolveBuiltAppCandidates,
} from '../../../src/infrastructure/tooling/install-desktop-app.mjs';

describe('install-desktop-app tooling', () => {
  it('parses dev and main modes with optional dry-run and target override', () => {
    expect(parseInstallArgs(['dev'], {})).toEqual({
      mode: 'dev',
      dryRun: false,
      targetPath: DEFAULT_MAC_INSTALL_TARGET,
    });
    expect(parseInstallArgs(['main', '--dry-run'], { LILKA_INSTALL_TARGET: '/tmp/CustomLilka.app' })).toEqual({
      mode: 'main',
      dryRun: true,
      targetPath: '/tmp/CustomLilka.app',
    });
    expect(() => parseInstallArgs(['invalid'], {})).toThrow();
  });

  it('resolves macOS built app candidates by architecture and locates the packaged bundle', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lilka-install-test-'));
    try {
      expect(resolveBuiltAppCandidates(root, 'arm64')[0]).toBe(path.join(root, 'dist-electron-out', 'mac-arm64', 'Lilka.app'));
      expect(resolveBuiltAppCandidates(root, 'x64')[0]).toBe(path.join(root, 'dist-electron-out', 'mac', 'Lilka.app'));

      const appPath = path.join(root, 'dist-electron-out', 'mac-arm64', 'Lilka.app');
      mkdirSync(appPath, { recursive: true });
      expect(findBuiltApp(root, 'arm64')).toBe(appPath);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
