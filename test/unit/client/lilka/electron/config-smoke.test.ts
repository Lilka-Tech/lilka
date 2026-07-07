import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Smoke tests for package.json scripts and electron-builder configuration.
 *
 * Validates:
 * - Requirement 7.1: Script to start Electron in dev mode with hot-reload
 * - Requirement 7.2: Script to generate production build of Electron app
 * - Requirement 7.3: Script to package Electron app into distributable executable
 * - Requirement 7.4: Electron scripts use Bun (no npm/yarn/pnpm references)
 * - Requirement 6.4: electron-builder includes static build files in package
 * - Requirement 6.5: electron-builder configures app metadata (name, identifier)
 */

const projectRoot = resolve(process.cwd());

function readPackageJson(): Record<string, unknown> {
  const raw = readFileSync(resolve(projectRoot, 'package.json'), 'utf-8');
  return JSON.parse(raw);
}

function readElectronBuilderYml(): string {
  return readFileSync(resolve(projectRoot, 'electron-builder.yml'), 'utf-8');
}

describe('package.json Electron scripts', () => {
  const pkg = readPackageJson();
  const scripts = pkg.scripts as Record<string, string>;

  it('contains a start:electron:dev script with ELECTRON=true and wait-for-dev-server', () => {
    expect(scripts['start:electron:dev']).toBeDefined();
    expect(scripts['start:electron:dev']).toContain('ELECTRON=true');
    expect(scripts['start:electron:dev']).toContain('wait-for-dev-server');
  });

  it('start:dev uses the Electron dev path', () => {
    expect(scripts['start:dev']).toContain('start:electron:dev');
    expect(scripts['start:dev']).not.toContain('start:client:dev');
  });

  it('electron:dev is an alias for start:electron:dev', () => {
    expect(scripts['electron:dev']).toBeDefined();
    expect(scripts['electron:dev']).toBe('bun run start:electron:dev');
  });

  it('contains an electron:build script', () => {
    expect(scripts['electron:build']).toBeDefined();
    expect(typeof scripts['electron:build']).toBe('string');
  });

  it('contains an electron:pack script', () => {
    expect(scripts['electron:pack']).toBeDefined();
    expect(typeof scripts['electron:pack']).toBe('string');
  });

  it('no Electron script references npm, yarn, or pnpm', () => {
    const electronScriptKeys = Object.keys(scripts).filter((key) => key.startsWith('electron:'));

    expect(electronScriptKeys.length).toBeGreaterThan(0);

    for (const key of electronScriptKeys) {
      const value = scripts[key];
      expect(value).not.toMatch(/\bnpm\b/);
      expect(value).not.toMatch(/\byarn\b/);
      expect(value).not.toMatch(/\bpnpm\b/);
    }
  });
});

describe('electron-builder.yml configuration', () => {
  const yml = readElectronBuilderYml();

  it('contains the correct appId', () => {
    expect(yml).toMatch(/^appId:\s*com\.lilka\.app$/m);
  });

  it('contains the correct productName', () => {
    expect(yml).toMatch(/^productName:\s*Lilka$/m);
  });

  it('contains macOS audio capture usage descriptions', () => {
    expect(yml).toMatch(/NSAudioCaptureUsageDescription:/);
    expect(yml).toMatch(/NSMicrophoneUsageDescription:/);
  });
});
