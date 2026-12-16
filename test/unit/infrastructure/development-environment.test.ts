import { describe, expect, it } from 'bun:test';
import { developmentEnvironment } from '../../../src/infrastructure/tooling/development-environment.mjs';

describe('development environment', () => {
  it('uses the real local Lilka data directory by default', () => {
    const env = developmentEnvironment({}, '/private/tmp/lilka-home');
    expect(env.LILKA_DATA_DIR).toBe('/private/tmp/lilka-home/.config/lilkatech/lilka');
    expect(env.LILKA_DATABASE_PATH).toBe('/private/tmp/lilka-home/.config/lilkatech/lilka/lilka.db');
    expect(env.DATABASE_PATH).toBe('/private/tmp/lilka-home/.config/lilkatech/lilka/lilka-api.db');
    expect(env.DATABASE_URL).toBe('sqlite:dev.db');
    expect(env.LILKA_PLUGIN_STORAGE_PATH).toBe('/private/tmp/lilka-home/.config/lilkatech/lilka/plugins');
    expect(env.LILKA_LEGACY_TIG_ROOT).toBe('/private/tmp/lilka-home/.config/lilkatech/lilka/tig');
    expect(env.LILKA_WORKTREE_ROOT).toBe('/private/tmp/lilka-home/.config/lilkatech/lilka/worktrees');
    expect(env.LILKA_MEMORY_USER_ROOT).toBeUndefined();
    expect(env.LILKA_MEMORY_PROJECT_ROOT).toBeUndefined();
  });

  it('honors an explicit absolute LILKA_DATA_DIR override and rejects relative paths', () => {
    const custom = developmentEnvironment({ LILKA_DATA_DIR: '/private/tmp/custom-lilka' }, '/private/tmp/lilka-home');
    expect(custom.LILKA_DATA_DIR).toBe('/private/tmp/custom-lilka');
    expect(custom.LILKA_DATABASE_PATH).toBe('/private/tmp/custom-lilka/lilka.db');
    expect(() => developmentEnvironment({ LILKA_DATA_DIR: 'relative/path' }, '/private/tmp/lilka-home')).toThrow();
  });
});
