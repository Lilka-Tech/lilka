import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { ApfelInstaller } from '@/server/lilka/apple-intelligence/domain/services/apfel-installer.service';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('ApfelInstaller', () => {
  let execFileSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    execFileSpy = spyOn(ExecHelper, 'execFile');
  });

  afterEach(() => {
    execFileSpy.mockRestore();
  });

  it('returns installed=true when apfel is already present', async () => {
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '/usr/local/bin/apfel\n', stderr: '', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('installs via homebrew when apfel is missing and brew is available', async () => {
    // which apfel -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });
    // which brew -> found
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '/opt/homebrew/bin/brew\n', stderr: '', signal: null });
    // brew install apfel -> success
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(true);
  });

  it('returns error when homebrew is not available', async () => {
    // which apfel -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });
    // which brew -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(false);
    expect(result.error).toContain('Homebrew not found');
  });

  it('returns error when brew install fails', async () => {
    // which apfel -> not found
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: '', signal: null });
    // which brew -> found
    execFileSpy.mockResolvedValueOnce({ exitCode: 0, stdout: '/opt/homebrew/bin/brew\n', stderr: '', signal: null });
    // brew install apfel -> failure
    execFileSpy.mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr: 'Error: formula not found', signal: null });

    const installer = new ApfelInstaller(mockLogger);
    const result = await installer.ensureInstalled();

    expect(result.installed).toBe(false);
    expect(result.error).toContain('brew install apfel failed');
  });
});
