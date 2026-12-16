import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { resolveUserShell } from '@/server/shared/helpers/resolve-user-shell.helper';

describe('ExecHelper output completion', () => {
  it('drains real process output and retains exit status', async () => {
    const result = await ExecHelper.execFile(
      process.execPath,
      ['-e', "process.stdout.write('x'.repeat(200000)); process.stderr.write('last diagnostic'); process.exitCode=7"],
      { timeout: 5000 },
    );
    expect(result.stdout).toBe('x'.repeat(200000));
    expect(result.stderr).toBe('last diagnostic');
    expect(result.exitCode).toBe(7);
  });

  it('still bounds runaway output, timeout and cancellation', async () => {
    await expect(
      ExecHelper.execFile(process.execPath, ['-e', "setInterval(()=>process.stdout.write('x'.repeat(2000)),1)"], { maxBuffer: 1024, timeout: 5000 }),
    ).rejects.toMatchObject({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
    await expect(ExecHelper.execFile(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 50 })).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    const controller = new AbortController();
    const pending = ExecHelper.execFile(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { abortSignal: controller.signal, timeout: 5000 });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ABORT_ERR' });
  });

  it('retains output delivered after process exit until both pipes close', async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    const context: any = { child, output: { stdout: [], stderr: [], stdoutBytes: 0, stderrBytes: 0 }, maxBuffer: 1024, settled: false };
    let result: any;
    (ExecHelper as any).bindOutputHandlers(context, (code: string) => {
      throw new Error(code);
    });
    (ExecHelper as any).bindProcessHandlers(
      context,
      {},
      (value: any) => {
        result = value;
      },
      (error: Error) => {
        throw error;
      },
    );
    child.stdout.write('worktree main\n');
    child.emit('exit', 0, null);
    expect(result).toBeUndefined();
    child.stdout.write('\nworktree managed\n');
    child.stderr.write('last diagnostic');
    child.emit('close', 0, null);
    expect(result).toEqual({ stdout: 'worktree main\n\nworktree managed\n', stderr: 'last diagnostic', exitCode: 0, signal: null });
  });
});

describe('resolveUserShell', () => {
  it('uses the user login shell with login+interactive args on macOS and defaults to bash on Linux', () => {
    const mac = resolveUserShell({ platform: 'darwin', env: { SHELL: '/bin/zsh' }, exists: () => true });
    expect(mac.shell).toBe('/bin/zsh');
    expect(mac.interactiveArgs).toEqual(['-l', '-i']);
    expect(mac.commandArgs('echo hi')).toEqual(['-l', '-c', 'echo hi']);
    expect(mac.isPosix).toBe(true);

    const linux = resolveUserShell({ platform: 'linux', env: {}, exists: () => true });
    expect(linux.shell).toBe('/bin/bash');
    expect(linux.interactiveArgs).toEqual(['-l', '-i']);

    const custom = resolveUserShell({ platform: 'darwin', env: { SHELL: '/opt/homebrew/bin/bash' }, exists: () => true });
    expect(custom.shell).toBe('/opt/homebrew/bin/bash');
    expect(custom.commandArgs('ls')).toEqual(['-l', '-c', 'ls']);

    const fish = resolveUserShell({ platform: 'linux', env: { SHELL: '/usr/bin/fish' }, exists: () => true });
    expect(fish.shell).toBe('/usr/bin/fish');
    expect(fish.interactiveArgs).toEqual(['--login', '--interactive']);
    expect(fish.commandArgs('ls')).toEqual(['--login', '-c', 'ls']);
  });

  it('prefers pwsh on Windows, falls back to Windows PowerShell and cmd.exe, and honours overrides', () => {
    const pwsh = resolveUserShell({ platform: 'win32', env: {}, exists: (filePath) => filePath === 'pwsh.exe' });
    expect(pwsh.shell).toBe('pwsh.exe');
    expect(pwsh.interactiveArgs).toEqual(['-NoLogo']);
    expect(pwsh.commandArgs('Get-ChildItem')).toEqual(['-NoLogo', '-Command', 'Get-ChildItem']);
    expect(pwsh.isPosix).toBe(false);

    const winPs = resolveUserShell({
      platform: 'win32',
      env: {},
      exists: (filePath) => filePath === 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    });
    expect(winPs.shell).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(winPs.commandArgs('echo hi')).toEqual(['-NoLogo', '-Command', 'echo hi']);

    const cmd = resolveUserShell({ platform: 'win32', env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }, exists: () => false });
    expect(cmd.shell).toBe('C:\\Windows\\System32\\cmd.exe');
    expect(cmd.commandArgs('echo hi')).toEqual(['/d', '/c', 'echo hi']);
    expect(cmd.interactiveArgs).toEqual([]);

    expect(resolveUserShell({ platform: 'darwin', env: { SHELL: '/bin/zsh', LILKA_TERMINAL_SHELL: '/bin/bash' }, exists: () => true }).shell).toBe('/bin/bash');
    expect(resolveUserShell({ platform: 'win32', env: { LILKA_TERMINAL_SHELL: 'pwsh.exe' }, exists: () => false }).shell).toBe('pwsh.exe');
  });
});
