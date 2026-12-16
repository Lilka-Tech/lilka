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

  it('resolves sibling dist-electron-dev when bun build inlines __dirname to the electron source folder', () => {
    const packageRoot = mkdtempSync(path.join(tmpdir(), 'lilka-electron-dev-'));
    const electronDir = path.join(packageRoot, 'electron');
    const distDevDir = path.join(packageRoot, 'dist-electron-dev');
    mkdirSync(electronDir, { recursive: true });
    mkdirSync(distDevDir, { recursive: true });
    const script = path.join(distDevDir, 'preload.js');
    writeFileSync(script, '// preload');
    expect(resolveElectronCompanionScript('preload.js', electronDir)).toBe(script);
  });

  it('prefers the runtime bundle directory over an inlined source directory', () => {
    const packageRoot = mkdtempSync(path.join(tmpdir(), 'lilka-electron-runtime-'));
    const sourceDir = path.join(packageRoot, 'electron');
    const runtimeDir = path.join(packageRoot, 'custom-runtime-out');
    mkdirSync(sourceDir, { recursive: true });
    mkdirSync(runtimeDir, { recursive: true });
    const script = path.join(runtimeDir, 'preload.js');
    writeFileSync(script, '// preload');
    expect(resolveElectronCompanionScript('preload.js', sourceDir, runtimeDir)).toBe(script);
  });
});
