import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { developmentEnvironment, testDevelopmentEnvironment } from '../../../src/infrastructure/tooling/development-environment.mjs';

describe('daily-use and development isolation', () => {
  it('overrides inherited production databases and mutable roots', () => {
    const env = developmentEnvironment(
      {
        LILKA_DATA_DIR: '/daily',
        LILKA_DATABASE_PATH: '/daily/db',
        DATABASE_URL: 'postgres://daily',
        DATABASE_PATH: '/daily/api',
        LILKA_PLUGIN_STORAGE_PATH: '/daily/plugins',
        LILKA_LEGACY_TIG_ROOT: '/daily/tig',
      },
      '/private/tmp/lilka-home',
    );
    expect(env.LILKA_DATA_DIR).toBe('/private/tmp/lilka-home/.lilka-dev');
    expect(env.LILKA_DATABASE_PATH).toBe('/private/tmp/lilka-home/.lilka-dev/lilka.db');
    expect(env.DATABASE_PATH).toBe('/private/tmp/lilka-home/.lilka-dev/lilka-api.db');
    expect(env.DATABASE_URL).toBe('sqlite:dev.db');
    expect(env.LILKA_PLUGIN_STORAGE_PATH).toBe('/private/tmp/lilka-home/.lilka-dev/plugins');
    expect(env.LILKA_LEGACY_TIG_ROOT).toBe('/private/tmp/lilka-home/.lilka-dev/tig');
    expect(env.LILKA_WORKTREE_ROOT).toBe('/private/tmp/lilka-home/.lilka-dev/worktrees');
  });

  it('rejects production roots, ancestors, descendants and relative overrides', () => {
    for (const root of [
      '/private/tmp/lilka-home/.config/lilkatech/lilka',
      '/private/tmp/lilka-home/.config/lilkatech/lilka/test',
      '/private/tmp/lilka-home/.lilka',
      '/private/tmp/lilka-home/.lilka/test',
      '/private/tmp/lilka-home',
      'relative',
    ]) {
      expect(() => developmentEnvironment({ LILKA_DEV_DATA_DIR: root }, '/private/tmp/lilka-home')).toThrow();
    }
  });

  it.each(['.lilka', '.config/lilkatech/lilka'])('rejects symbolic links into the daily-use profile (%s)', (productionDirectory) => {
    const home = mkdtempSync(path.join(tmpdir(), 'lilka-isolation-'));
    try {
      const productionRoot = path.join(home, productionDirectory);
      mkdirSync(productionRoot, { recursive: true });
      symlinkSync(productionRoot, path.join(home, 'alias'));
      expect(() => developmentEnvironment({ LILKA_DEV_DATA_DIR: path.join(home, 'alias') }, home)).toThrow();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('isolated test instance', () => {
  it('uses its own data directory, ports and local service origins', () => {
    const home = '/private/tmp/lilka-home';
    const env = testDevelopmentEnvironment({}, home);

    expect(env.LILKA_DATA_DIR).toBe(path.join(home, '.lilka-test'));
    expect(env.LILKA_DATA_DIR).not.toBe(developmentEnvironment({}, home).LILKA_DATA_DIR);
    expect(env.LILKA_DATABASE_PATH).toBe(path.join(home, '.lilka-test', 'lilka.db'));
    expect(env.PORT).toBe('3100');
    expect(env.LILKA_DEV_SERVER_PORT).toBe('3100');
    expect(env.LILKA_DEV_API_PORT).toBe('3101');
    expect(env.LILKA_SERVER_PORT).toBe('3100');
    expect(env.LILKA_VITE_PORT).toBe('5180');
    expect(env.CODING_AGENTS_PORT).toBe('3103');
    expect(env.LILKA_PLATFORM_API_URL).toBe('http://127.0.0.1:3101');
    expect(env.LILKA_CODING_AGENTS_API_URL).toBe('http://127.0.0.1:3103');
    expect(env.LILKA_SUPERVISOR_HEALTH_URL).toBe('http://127.0.0.1:3100/health');
  });

  it('honors explicit test overrides', () => {
    const env = testDevelopmentEnvironment(
      {
        LILKA_TEST_DATA_DIR: '/private/tmp/lilka-custom-test',
        LILKA_TEST_SERVER_PORT: '4100',
        LILKA_TEST_API_PORT: '4101',
        LILKA_TEST_CODING_AGENTS_PORT: '4103',
        LILKA_TEST_VITE_PORT: '5280',
      },
      '/private/tmp/lilka-home',
    );

    expect(env.LILKA_DATA_DIR).toBe('/private/tmp/lilka-custom-test');
    expect(env.PORT).toBe('4100');
    expect(env.LILKA_DEV_API_PORT).toBe('4101');
    expect(env.CODING_AGENTS_PORT).toBe('4103');
    expect(env.LILKA_VITE_PORT).toBe('5280');
    expect(env.LILKA_CODING_AGENTS_API_URL).toBe('http://127.0.0.1:4103');
  });
});
