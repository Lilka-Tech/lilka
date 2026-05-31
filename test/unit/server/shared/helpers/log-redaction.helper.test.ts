import { describe, expect, it } from 'bun:test';
import { redactSecrets, summarizeCommand, summarizeCommandWithArgs, summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';

describe('log redaction utilities', () => {
  it('summarizes tool args without logging raw string payloads or secrets', () => {
    const summary = summarizeToolArgs({
      token: 'sk-supersecretvalue123456',
      prompt: 'private user prompt with sensitive details',
      nested: { authorization: 'Bearer abc.def.ghi123456789' },
    });

    expect(summary).toContain('token:<redacted>');
    expect(summary).toContain('prompt:string');
    expect(summary).toContain('nested:object');
    expect(summary).not.toContain('sk-supersecretvalue123456');
    expect(summary).not.toContain('private user prompt');
    expect(summary).not.toContain('Bearer abc.def');
  });

  it('redacts sensitive keys recursively when detailed payload logging is enabled', () => {
    process.env.LILKA_LOG_SENSITIVE_TOOL_PAYLOADS = 'true';
    try {
      const summary = summarizeToolArgs({
        path: '/tmp/private.txt',
        token: 'sk-supersecretvalue123456',
        nested: { password: 'hunter2' },
      });

      expect(summary).toContain('/tmp/private.txt');
      expect(summary).toContain('"token":"<redacted>"');
      expect(summary).toContain('"password":"<redacted>"');
      expect(summary).not.toContain('sk-supersecretvalue123456');
      expect(summary).not.toContain('hunter2');
    } finally {
      delete process.env.LILKA_LOG_SENSITIVE_TOOL_PAYLOADS;
    }
  });

  it('summarizes commands by executable, length and fingerprint only', () => {
    const summary = summarizeCommand('node -e "console.log(process.env.SECRET_TOKEN)"');

    expect(summary).toContain('executable=node');
    expect(summary).toContain('length=');
    expect(summary).toContain('sha=');
    expect(summary).not.toContain('SECRET_TOKEN');
  });

  it('summarizes commands with args without logging raw args', () => {
    const summary = summarizeCommandWithArgs('node', ['-e', 'console.log("sk-secretsecretsecret")']);

    expect(summary).toContain('executable=node');
    expect(summary).toContain('args=2');
    expect(summary).toContain('sha=');
    expect(summary).not.toContain('sk-secretsecretsecret');
  });

  it('redacts known token shapes in error messages', () => {
    expect(redactSecrets('failed with Bearer abcdefghijklmnopqrstuvwxyz')).toBe('failed with <redacted>');
    expect(redactSecrets('failed with ghp_abcdefghijklmnopqrstuvwxyz')).toBe('failed with <redacted>');
  });
});
