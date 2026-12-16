import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertCompleteRelease, assertPlatformAssets, platformAssets } from '../../../src/infrastructure/repo/scripts/releases/desktop-assets.mjs';
import { executeRelease } from '../../../src/infrastructure/repo/scripts/releases/publish-desktop.mjs';

const desktopComplete = Object.entries(platformAssets).flatMap(([platform, files]) =>
  [...files, `dist-bundle-report-${platform}.json`].map((name) => ({ name, size: 100 })),
);
const complete = desktopComplete;
describe('desktop release publication boundary', () => {
  it('rejects release mutations from a pull request before invoking GitHub', () => {
    const child = Bun.spawnSync([process.execPath, path.resolve('src/infrastructure/repo/scripts/releases/publish-desktop.mjs'), 'prepare'], {
      env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', RELEASE_TAG: 'v0.20260907.1', GH_TOKEN: '', GITHUB_TOKEN: '' },
    });
    expect(child.exitCode).not.toBe(0);
    expect(child.stderr.toString()).toContain('Pull requests cannot modify releases');
  });
  it('requires the installers, update metadata and reports from every platform', () => {
    expect(() => assertCompleteRelease(desktopComplete)).not.toThrow();
    for (const file of desktopComplete) expect(() => assertCompleteRelease(desktopComplete.filter((asset) => asset.name !== file.name))).toThrow();
  });
  it('rejects empty assets and unsupported platform uploads', () => {
    expect(() => assertCompleteRelease(complete.map((asset) => ({ ...asset, size: 0 })))).toThrow();
    expect(() => assertPlatformAssets([], 'unknown')).toThrow();
    expect(() => assertPlatformAssets(['Lilka-mac-arm64.dmg'], 'macOS')).toThrow('Lilka-mac-arm64.zip');
  });
});

describe('draft release lifecycle', () => {
  const options = { tag: 'v0.20260907.1', sourceSha: 'a'.repeat(40), eventName: 'push', platform: 'Windows' };
  it('creates a draft and refuses to mutate an already public release', () => {
    const calls: string[][] = [];
    executeRelease({
      ...options,
      mode: 'prepare',
      gh: (args: string[]) => {
        calls.push(args);
        return '[]';
      },
    });
    expect(calls[1]).toContain('--draft');
    expect(calls[1]).toContain('Lilka-Tech/lilka');
    expect(() => executeRelease({ ...options, mode: 'publish', gh: () => JSON.stringify({ isDraft: false, assets: complete }) })).toThrow('already published');
  });
  it('accepts semantic release tags like v0.1.0 targeting the validated SHA', () => {
    const calls: string[][] = [];
    executeRelease({
      ...options,
      tag: 'v0.1.0',
      mode: 'prepare',
      gh: (args: string[]) => {
        calls.push(args);
        return '[]';
      },
    });
    expect(calls[1]).toContain('v0.1.0');
    expect(calls[1]).toContain('--target');
    expect(calls[1]).toContain(options.sourceSha);
  });
  it('publishes only a complete draft', () => {
    const calls: string[][] = [];
    executeRelease({
      ...options,
      mode: 'publish',
      gh: (args: string[]) => {
        calls.push(args);
        return JSON.stringify({ isDraft: true, assets: complete });
      },
    });
    expect(calls[1]).toContain('--draft=false');
    const incomplete: string[][] = [];
    expect(() =>
      executeRelease({
        ...options,
        mode: 'publish',
        gh: (args: string[]) => {
          incomplete.push(args);
          return JSON.stringify({ isDraft: true, assets: [] });
        },
      }),
    ).toThrow('Missing');
    expect(incomplete).toHaveLength(1);
  });
  it('uploads verified installers and a platform-specific report to the draft', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'lilka-release-test-'));
    try {
      const output = path.join(directory, 'dist');
      mkdirSync(output);
      for (const name of platformAssets.Windows) writeFileSync(path.join(output, name), 'fixture');
      const reportPath = path.join(directory, 'report.json');
      writeFileSync(reportPath, '{}');
      const calls: string[][] = [];
      executeRelease({
        ...options,
        mode: 'upload',
        directory: output,
        reportPath,
        gh: (args: string[]) => {
          calls.push(args);
          return JSON.stringify({ isDraft: true, assets: [] });
        },
      });
      expect(calls[1].slice(0, 2)).toEqual(['release', 'upload']);
      expect(calls[1]).toContain(path.join(output, 'Lilka-win-x64.exe'));
      expect(calls[1]).toContain(path.join(output, 'dist-bundle-report-Windows.json'));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
