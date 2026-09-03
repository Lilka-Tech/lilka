import { describe, expect, it } from 'bun:test';
import { resolveUserShell } from '@/server/shared/helpers/resolve-user-shell.helper';

describe('resolveUserShell', () => {
  it('uses the user login shell with login+interactive args on macOS', () => {
    const result = resolveUserShell({ platform: 'darwin', env: { SHELL: '/bin/zsh' }, exists: () => true });
    expect(result.shell).toBe('/bin/zsh');
    expect(result.interactiveArgs).toEqual(['-l', '-i']);
    expect(result.commandArgs('echo hi')).toEqual(['-l', '-c', 'echo hi']);
    expect(result.isPosix).toBe(true);
  });

  it('defaults to bash on Linux when SHELL is unset', () => {
    const result = resolveUserShell({ platform: 'linux', env: {}, exists: () => true });
    expect(result.shell).toBe('/bin/bash');
    expect(result.interactiveArgs).toEqual(['-l', '-i']);
  });

  it('respects a custom SHELL such as bash on macOS', () => {
    const result = resolveUserShell({ platform: 'darwin', env: { SHELL: '/opt/homebrew/bin/bash' }, exists: () => true });
    expect(result.shell).toBe('/opt/homebrew/bin/bash');
    expect(result.commandArgs('ls')).toEqual(['-l', '-c', 'ls']);
  });

  it('handles fish with login/interactive flags it accepts', () => {
    const result = resolveUserShell({ platform: 'linux', env: { SHELL: '/usr/bin/fish' }, exists: () => true });
    expect(result.shell).toBe('/usr/bin/fish');
    expect(result.interactiveArgs).toEqual(['--login', '--interactive']);
    expect(result.commandArgs('ls')).toEqual(['--login', '-c', 'ls']);
  });

  it('prefers PowerShell 7 (pwsh) on Windows and loads the profile', () => {
    const result = resolveUserShell({
      platform: 'win32',
      env: {},
      exists: (path) => path === 'pwsh.exe',
    });
    expect(result.shell).toBe('pwsh.exe');
    // No -NoProfile: an interactive PowerShell session loads $PROFILE.
    expect(result.interactiveArgs).toEqual(['-NoLogo']);
    expect(result.commandArgs('Get-ChildItem')).toEqual(['-NoLogo', '-Command', 'Get-ChildItem']);
    expect(result.isPosix).toBe(false);
  });

  it('falls back to Windows PowerShell when pwsh is absent', () => {
    const result = resolveUserShell({
      platform: 'win32',
      env: {},
      exists: (path) => path === 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    });
    expect(result.shell).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(result.commandArgs('echo hi')).toEqual(['-NoLogo', '-Command', 'echo hi']);
  });

  it('uses cmd.exe from ComSpec when no PowerShell is available', () => {
    const result = resolveUserShell({
      platform: 'win32',
      env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
      exists: () => false,
    });
    expect(result.shell).toBe('C:\\Windows\\System32\\cmd.exe');
    // cmd has no user profile; /d skips AutoRun, /c runs the command.
    expect(result.commandArgs('echo hi')).toEqual(['/d', '/c', 'echo hi']);
    expect(result.interactiveArgs).toEqual([]);
  });

  it('honours LILKA_TERMINAL_SHELL override on unix', () => {
    const result = resolveUserShell({
      platform: 'darwin',
      env: { SHELL: '/bin/zsh', LILKA_TERMINAL_SHELL: '/bin/bash' },
      exists: () => true,
    });
    expect(result.shell).toBe('/bin/bash');
  });

  it('honours LILKA_TERMINAL_SHELL override on Windows', () => {
    const result = resolveUserShell({
      platform: 'win32',
      env: { LILKA_TERMINAL_SHELL: 'pwsh.exe' },
      exists: () => false,
    });
    expect(result.shell).toBe('pwsh.exe');
  });
});
