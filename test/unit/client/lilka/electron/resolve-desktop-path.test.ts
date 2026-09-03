import { describe, expect, it } from 'bun:test';
import { resolveDesktopEnvPath } from '@/client/lilka/electron/resolve-desktop-path';

describe('resolveDesktopEnvPath', () => {
  it('returns the current PATH unchanged on Windows', () => {
    const result = resolveDesktopEnvPath({
      platform: 'win32',
      env: { Path: 'C:\\Windows\\System32;C:\\nodejs' },
      readShellPath: () => 'should-not-be-used',
    });
    expect(result).toBe('C:\\Windows\\System32;C:\\nodejs');
  });

  it('augments a minimal GUI PATH with common node install dirs on macOS', () => {
    const result = resolveDesktopEnvPath({
      platform: 'darwin',
      home: '/Users/dev',
      env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
      shell: '', // no shell → rely on the well-known dir fallback
    });

    const parts = result.split(':');
    // Existing entries are preserved and come first.
    expect(parts.slice(0, 4)).toEqual(['/usr/bin', '/bin', '/usr/sbin', '/sbin']);
    // Homebrew (arm64 + intel) locations are unioned in.
    expect(parts).toContain('/opt/homebrew/bin');
    expect(parts).toContain('/usr/local/bin');
    // Version-manager locations relative to home are included.
    expect(parts).toContain('/Users/dev/.volta/bin');
    expect(parts).toContain('/Users/dev/.fnm/current/bin');
  });

  it('includes the login-shell PATH when a shell is available', () => {
    const result = resolveDesktopEnvPath({
      platform: 'darwin',
      home: '/Users/dev',
      env: { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' },
      readShellPath: (shell) => {
        expect(shell).toBe('/bin/zsh');
        return '/Users/dev/.nvm/versions/node/v20.11.0/bin:/usr/bin:/bin';
      },
    });

    const parts = result.split(':');
    expect(parts).toContain('/Users/dev/.nvm/versions/node/v20.11.0/bin');
  });

  it('deduplicates PATH entries while preserving first-seen order', () => {
    const result = resolveDesktopEnvPath({
      platform: 'darwin',
      home: '/Users/dev',
      env: { PATH: '/usr/bin:/bin', SHELL: '/bin/bash' },
      readShellPath: () => '/opt/homebrew/bin:/usr/bin', // /usr/bin duplicated
    });

    const parts = result.split(':');
    const usrBinOccurrences = parts.filter((entry) => entry === '/usr/bin');
    expect(usrBinOccurrences).toHaveLength(1);
    // First occurrence order is kept: /usr/bin appears before /opt/homebrew/bin.
    expect(parts.indexOf('/usr/bin')).toBeLessThan(parts.indexOf('/opt/homebrew/bin'));
  });

  it('honours NVM_BIN and FNM_DIR when exported', () => {
    const result = resolveDesktopEnvPath({
      platform: 'darwin',
      home: '/Users/dev',
      env: {
        PATH: '/usr/bin',
        NVM_BIN: '/Users/dev/.nvm/versions/node/v22.0.0/bin',
        FNM_DIR: '/Users/dev/.local/share/fnm',
      },
      shell: '',
    });

    const parts = result.split(':');
    expect(parts).toContain('/Users/dev/.nvm/versions/node/v22.0.0/bin');
    expect(parts).toContain('/Users/dev/.local/share/fnm/current/bin');
  });

  it('falls back to the current PATH when the shell lookup fails and PATH is empty', () => {
    const result = resolveDesktopEnvPath({
      platform: 'darwin',
      home: '/Users/dev',
      env: { PATH: '', SHELL: '/bin/zsh' },
      readShellPath: () => null,
    });

    // With no current PATH and no shell PATH, we still return the well-known dirs.
    expect(result).toContain('/opt/homebrew/bin');
  });

  it('does not throw when given a bare environment (default shell reader is best-effort)', () => {
    // With no readShellPath injected and no SHELL set, the resolver must not
    // attempt to spawn anything and must still produce a usable PATH.
    let result = '';
    expect(() => {
      result = resolveDesktopEnvPath({
        platform: 'darwin',
        home: '/Users/dev',
        env: { PATH: '/usr/bin' },
      });
    }).not.toThrow();
    expect(result).toContain('/opt/homebrew/bin');
  });
});
