import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { ApfelInstaller } from '@/server/lilka/apple-intelligence/domain/services/apfel-installer.service';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelInstaller - exception handling', () => {
  let execFileSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    execFileSpy = spyOn(ExecHelper, 'execFile');
  });

  afterEach(() => {
    execFileSpy.mockRestore();
  });

  it('returns installed=false when which command throws and brew also throws', async () => {
    // which apfel -> throws
    execFileSpy.mockRejectedValueOnce(new Error('spawn ENOENT'));
    // which brew -> also throws
    execFileSpy.mockRejectedValueOnce(new Error('spawn ENOENT'));

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(false);
    expect(result.error).toContain('Failed to install apfel');
  });

  it('handles timeout on which apfel gracefully', async () => {
    // which apfel -> timeout error
    execFileSpy.mockRejectedValueOnce(new Error('Process timed out after 5000ms'));
    // which brew -> found
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '/opt/homebrew/bin/brew\n', stderr: '', signal: null });
    // brew install -> success
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(true);
  });

  it('handles exception during brew install gracefully', async () => {
    // which apfel -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });
    // which brew -> found
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '/opt/homebrew/bin/brew\n', stderr: '', signal: null });
    // brew install -> throws
    execFileSpy.mockRejectedValueOnce(new Error('SIGKILL'));

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(false);
    expect(result.error).toContain('Failed to install apfel');
    expect(result.error).toContain('SIGKILL');
  });

  it('handles non-Error thrown values', async () => {
    // which apfel -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });
    // which brew -> found
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '/opt/homebrew/bin/brew\n', stderr: '', signal: null });
    // brew install -> throws non-Error
    execFileSpy.mockRejectedValueOnce('unexpected string error');

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(false);
    expect(result.error).toContain('Failed to install apfel');
  });

  it('detects apfel from stdout with extra whitespace', async () => {
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '  /usr/local/bin/apfel  \n', stderr: '', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(true);
  });

  it('treats empty stdout with exitCode 0 as not installed', async () => {
    // which returns 0 but empty stdout (edge case)
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '', signal: null });
    // which brew -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(false);
  });
});
