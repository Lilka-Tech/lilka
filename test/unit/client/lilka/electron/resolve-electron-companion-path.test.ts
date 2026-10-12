import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveElectronCompanionScript } from '@/client/lilka/electron/resolve-electron-companion-path';

describe('resolveElectronCompanionScript', () => {
  it('prefers a script next to the main process directory', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'lilka-electron-'));
    const script = path.join(root, 'preload.js');
    writeFileSync(script, '// preload');
    expect(resolveElectronCompanionScript('preload.js', root)).toBe(script);
  });

  it('falls back to sibling dist-electron when the main dir has no compiled script', () => {
    const packageRoot = mkdtempSync(path.join(tmpdir(), 'lilka-electron-pkg-'));
    const electronDir = path.join(packageRoot, 'electron');
    const distDir = path.join(packageRoot, 'dist-electron');
    mkdirSync(electronDir, { recursive: true });
    mkdirSync(distDir, { recursive: true });
    const script = path.join(distDir, 'preload.js');
    writeFileSync(script, '// preload');
    expect(resolveElectronCompanionScript('preload.js', electronDir)).toBe(script);
  });
});
