import { describe, expect, it, mock, beforeEach } from 'bun:test';
import * as child_process from 'node:child_process';

const mockExec = mock((cmd, options, callback) => {
  const cb = typeof options === 'function' ? options : callback;
  if (cb) cb(null, { stdout: '', stderr: '' });
  return {} as any;
});

const mockExecFile = mock((file, args, options, callback) => {
  const cb = typeof options === 'function' ? options : callback;
  if (cb) cb(null, { stdout: '', stderr: '' });
  return {} as any;
});

mock.module('node:child_process', () => ({
  exec: mockExec,
  execFile: mockExecFile,
}));

describe('SkillCliService (Security Verification)', () => {
  let SkillCliService: any;

  beforeEach(async () => {
    const module = await import('@/server/modules/skills/domain/services/skill-cli.service');
    SkillCliService = module.SkillCliService;
    mockExec.mockClear();
    mockExecFile.mockClear();
  });

  it('should pass malicious input as literal argument to execFile in remove()', async () => {
    const service = new SkillCliService();
    const maliciousSkillName = 'some-skill"; touch /tmp/pwned; #';

    try {
      await service.remove(maliciousSkillName);
    } catch (e) {}

    expect(mockExec.mock.calls.length).toBe(0);
    expect(mockExecFile.mock.calls.length).toBe(1);

    const [file, args] = mockExecFile.mock.calls[0];
    expect(file).toBe('npx');
    expect(args).toContain(maliciousSkillName);
    // Malicious input is now just one of the arguments, not part of a shell command
  });

  it('should pass malicious input as literal argument to execFile in find()', async () => {
    const service = new SkillCliService();
    const maliciousQuery = '"; touch /tmp/pwned_find; #';

    try {
      await service.find(maliciousQuery);
    } catch (e) {}

    expect(mockExec.mock.calls.length).toBe(0);
    expect(mockExecFile.mock.calls.length).toBe(1);

    const [file, args] = mockExecFile.mock.calls[0];
    expect(file).toBe('npx');
    expect(args).toContain(maliciousQuery);
  });

  it('should pass malicious input as literal argument to execFile in install()', async () => {
    const service = new SkillCliService();
    const repo = 'repo';
    const maliciousSkillName = '"; touch /tmp/pwned_install; #';

    try {
      await service.install(repo, maliciousSkillName);
    } catch (e) {}

    expect(mockExec.mock.calls.length).toBe(0);
    expect(mockExecFile.mock.calls.length).toBe(1);

    const [file, args] = mockExecFile.mock.calls[0];
    expect(file).toBe('npx');
    expect(args).toContain(maliciousSkillName);
  });
});
