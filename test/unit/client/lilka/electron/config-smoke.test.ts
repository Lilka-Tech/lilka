import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';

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
  return readFileSync(resolve(projectRoot, 'src/infrastructure/repo/electron-builder.yml'), 'utf-8');
}

function readDesktopReleaseWorkflow(): string {
  return readFileSync(resolve(projectRoot, '.github/workflows/desktop-release.yml'), 'utf-8');
}

describe('package.json Electron scripts', () => {
  const pkg = readPackageJson();
  const publicScripts = pkg.scripts as Record<string, string>;
  const scripts = { ...publicScripts, ...JSON.parse(readFileSync(resolve(projectRoot, 'src/infrastructure/tooling/development-commands.json'), 'utf8')) };

  it('isolates every development entry point before launching the stack', () => {
    for (const name of ['start:dev', 'start:remote-api', 'start:prd', 'dev:electron', 'db:bootstrap']) {
      expect(publicScripts[name]).toContain(`run-development.mjs ${name}`);
    }
  });

  it('start:dev launches Electron after waiting for the local server', () => {
    expect(scripts['start:dev']).toContain('wait-for-dev-server');
    expect(scripts['start:dev']).toContain('bun run dev:electron');
    expect(scripts['dev:electron']).toContain('start-electron-dev.mjs');
  });

  it('keeps development compilation separate from the packaged entrypoint', () => {
    const launcher = readFileSync(resolve(projectRoot, 'test/scripts/start-electron-dev.mjs'), 'utf8');
    expect(launcher).toContain('dist-electron-dev/main.js');
    expect(launcher).not.toContain("resolve(clientRoot, 'dist-electron/main.js')");
    expect(pkg.main).toBe('src/client/lilka/dist-electron/main.js');
  });

  it('keeps repetitive framework logs out of embedded terminals without raising the application log level', () => {
    expect(scripts['start:dev'].match(/LILKA_COMPACT_LOGS=true/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(readFileSync(resolve(projectRoot, 'test/scripts/dev-preflight.mjs'), 'utf-8')).toContain('LILKA_COMPACT_LOGS');
    expect(scripts['start:dev']).not.toContain('LILKA_LOG_LEVEL=warn');
  });

  it('releases dependency-optimization memory before starting the persistent stack', () => {
    const preflight = readFileSync(resolve(projectRoot, 'test/scripts/dev-preflight.mjs'), 'utf-8');
    expect(preflight).toMatch(/runBunScript\('generate'/);
    expect(preflight).toMatch(/runBunScript\('dev:optimize'/);
    expect(scripts['start:dev']).toContain('dev-preflight.mjs');
    expect(scripts['dev:optimize']).toContain('vite optimize');
    expect(scripts['start:dev']).toContain('bun run dev:electron');
    expect(scripts['dev:diagnose']).toContain('diagnose-dev-memory.mjs');
  });

  it('uses an explicit production profile for the remote API', () => {
    expect(scripts['start:remote-api']).toContain('--mode production');
    expect(scripts['start:prd']).toContain('--mode production');
    expect(scripts['start:prd']).toContain('supervise-lilka-server.mjs');
    expect(scripts['start:stg']).toBeUndefined();
  });

  it('contains a build:electron script', () => {
    expect(scripts['build:electron']).toBeDefined();
    expect(typeof scripts['build:electron']).toBe('string');
  });

  it('builds and smokes the self-contained desktop runtime', () => {
    expect(scripts['build:desktop-runtime']).toContain('build-desktop-runtime.ts');
    expect(scripts['build:electron']).toContain('build:desktop-runtime');
    expect(scripts['test:desktop-runtime']).toContain('desktop-runtime-smoke.mjs');
    expect(scripts['report:desktop-bundle']).toContain('report-desktop-bundle.ts');
  });

  it('no Electron script references npm, yarn, or pnpm', () => {
    const electronScriptKeys = ['start:dev', 'start:remote-api', 'build:electron'];

    expect(electronScriptKeys.length).toBeGreaterThan(0);

    for (const key of electronScriptKeys) {
      const value = scripts[key];
      expect(value).not.toMatch(/\bnpm\b/);
      expect(value).not.toMatch(/\byarn\b/);
      expect(value).not.toMatch(/\bpnpm\b/);
    }
  });
});

describe('Electron builder configuration', () => {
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

  it('uses committed Lilka icons for every desktop platform', () => {
    const config = parse(yml);
    expect(config.mac.icon).toBe('src/assets/packaging/icon.icns');
    expect(config.win.icon).toBe('src/assets/packaging/icon.ico');
    expect(config.linux.icon).toBe('src/assets/packaging/icons');
    expect(existsSync(resolve(projectRoot, 'src/assets/packaging/icon.png'))).toBe(true);
    expect(existsSync(resolve(projectRoot, 'src/assets/packaging/icon.icns'))).toBe(true);
    expect(existsSync(resolve(projectRoot, 'src/assets/packaging/icon.ico'))).toBe(true);
  });

  it('requires hardened runtime and notarization for macOS releases', () => {
    expect(yml).toMatch(/^\s+hardenedRuntime:\s*true$/m);
    expect(yml).toMatch(/^\s+notarize:\s*true$/m);
  });

  it('publishes update metadata to the public Lilka release repository', () => {
    expect(yml).toMatch(/^publish:$/m);
    expect(yml).toMatch(/^\s+provider:\s*github$/m);
    expect(yml).toMatch(/^\s+owner:\s*Lilka-Tech$/m);
    expect(yml).toMatch(/^\s+repo:\s*lilka-releases$/m);
  });

  it('ships only the pruned runtime as an extra resource', () => {
    expect(yml).toMatch(/^extraResources:$/m);
    expect(yml).toMatch(/^\s+- from:\s*dist-lilka-runtime\/bin$/m);
    expect(yml).toMatch(/^\s+to:\s*runtime\/bin$/m);
    expect(yml).toMatch(/^\s+- from:\s*dist-lilka-runtime\/modules$/m);
    expect(yml).toMatch(/^\s+to:\s*runtime\/node_modules$/m);
    expect(yml).toMatch(/^npmRebuild:\s*false$/m);
    expect(yml).toContain('!node_modules/**/*');
  });
});

describe('desktop release workflow', () => {
  const workflow = readDesktopReleaseWorkflow();

  it('allows unsigned macOS or Windows artifacts when signing secrets are absent', () => {
    expect(workflow).toContain('Report desktop signing mode');
    expect(workflow).toContain('publishing an unsigned macOS artifact');
    expect(workflow).toContain('CSC_IDENTITY_AUTO_DISCOVERY=false');
    expect(workflow).toContain('Verify Windows Authenticode signature');
    expect(workflow).not.toContain('Require desktop signing credentials');
    expect(workflow).not.toContain('macOS signing/notarization credentials are required');
  });

  it('smokes the copied packaged runtime without mounting or validating a DMG', () => {
    expect(workflow).toContain('LILKA_RUNTIME_ROOT="$runtime_root" bun run test:desktop-runtime');
    expect(workflow).not.toContain('hdiutil');
    expect(workflow).not.toContain('stapler validate "$dmg_path"');
  });
});
