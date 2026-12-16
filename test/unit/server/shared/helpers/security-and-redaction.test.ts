import { describe, expect, it, test } from 'bun:test';
import { isAllowedLocalHost, isAllowedLocalOrigin } from '@/server/shared/helpers/http/local-origin-policy';
import { assertSafeLearningPayload } from '@/server/shared/helpers/learning-payload-safety.helper';
import { redactSecrets, summarizeCommand, summarizeCommandWithArgs, summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';
import {
  OMITTED_STREAM_PART_TYPE,
  portableMessageContent,
  portableProviderBaseUrl,
  portableStreamParts,
  redactProjectSnapshotValue,
  sanitizeHarnessPortableValue,
  sanitizeHarnessText,
} from '@/server/shared/helpers/project-snapshot-security.helper';
import { assertPublicHostname, isAllowedPublicResultUrl } from '@/server/shared/security/public-egress.helper';

describe('learning payload credential safety', () => {
  it('rejects nested signals, titles, scripts, prompts and JSON credential fields without echoing the secret', () => {
    for (const secret of [
      'sk-synthetic-credential-do-not-retain',
      'ghp_syntheticcredential12345',
      'Bearer syntheticcredential12345',
      'AKIAABCDEFGHIJKLMNOP',
      '-----BEGIN PRIVATE KEY-----',
      'password=syntheticPassword123',
    ]) {
      for (const payload of [
        { problem: secret },
        { routes: [{ title: secret, proposedChange: { systemPrompt: secret } }] },
        { routes: [{ proposedChange: { files: [{ path: 'scripts/check.py', content: secret }] } }] },
      ]) {
        expect(() => assertSafeLearningPayload(payload)).toThrow('LEARNING_CONTAINS_RECOGNIZED_SECRET');
        try {
          assertSafeLearningPayload(payload);
        } catch (error) {
          expect(String(error)).not.toContain(secret);
        }
      }
    }
    expect(() => assertSafeLearningPayload({ proposedChange: { password: 'hidden' } })).toThrow();
  });

  it('allows security procedures, source UUIDs and script contracts without credentials', () => {
    expect(() =>
      assertSafeLearningPayload({
        problem: 'Never retain credentials or passwords.',
        sourceIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        routes: [
          {
            proposedChange: {
              files: [{ path: 'SKILL.md', content: 'Use authenticated read-only tools and verify the published page.' }],
              scripts: [{ arguments: [{ name: 'password', type: 'string', description: 'Read from environment, never store.' }] }],
            },
          },
        ],
      }),
    ).not.toThrow();
  });
});

describe('local-origin-policy & public-egress.helper', () => {
  it('allows the desktop file origin and local development origins and rejects remote origins', () => {
    expect(isAllowedLocalOrigin(undefined)).toBe(true);
    expect(isAllowedLocalOrigin('null')).toBe(true);
    expect(isAllowedLocalOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedLocalOrigin('http://127.0.0.1:3000')).toBe(true);
    expect(isAllowedLocalOrigin('https://evil.example')).toBe(false);
    expect(isAllowedLocalOrigin('file://')).toBe(false);
    expect(isAllowedLocalOrigin('not a url')).toBe(false);
    expect(isAllowedLocalHost('127.0.0.1:3000')).toBe(true);
    expect(isAllowedLocalHost('localhost:5173')).toBe(true);
    expect(isAllowedLocalHost('evil.example:3000')).toBe(false);
    expect(isAllowedLocalHost(undefined)).toBe(false);
  });

  it('validates public hostnames and filters non-http(s) result URLs', async () => {
    await expect(assertPublicHostname('localhost')).rejects.toThrow(/localhost/i);
    await expect(assertPublicHostname('example.com')).resolves.toBeUndefined();
    expect(isAllowedPublicResultUrl('https://example.com/a')).toBe(true);
    expect(isAllowedPublicResultUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedPublicResultUrl('file:///etc/passwd')).toBe(false);
  });
});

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

  it('summarizes commands and redacts known token shapes in error messages', () => {
    const summary = summarizeCommand('node -e "console.log(process.env.SECRET_TOKEN)"');
    expect(summary).toContain('executable=node');
    expect(summary).toContain('length=');
    expect(summary).toContain('sha=');
    expect(summary).not.toContain('SECRET_TOKEN');

    const withArgs = summarizeCommandWithArgs('node', ['-e', 'console.log("sk-secretsecretsecret")']);
    expect(withArgs).toContain('executable=node');
    expect(withArgs).toContain('args=2');
    expect(withArgs).toContain('sha=');
    expect(withArgs).not.toContain('sk-secretsecretsecret');

    expect(redactSecrets('failed with Bearer abcdefghijklmnopqrstuvwxyz')).toBe('failed with <redacted>');
    expect(redactSecrets('failed with ghp_abcdefghijklmnopqrstuvwxyz')).toBe('failed with <redacted>');
  });
});

describe('portable provider URL & stream part sanitization', () => {
  test('removes URL credentials and empties sensitive query values without changing nonsecret URLs', () => {
    const source = 'https://username:password@Example.test/v1/models?region=us&api_key=key&sig=signature&api%5Fkey=other&token=one&token=two&filter=a%20b#docs';
    const expected = 'https://Example.test/v1/models?region=us&api_key=&sig=&api%5Fkey=&token=&token=&filter=a%20b#docs';
    expect(portableProviderBaseUrl(source)).toBe(expected);
    expect(redactProjectSnapshotValue({ baseUrl: source })).toEqual({ baseUrl: expected });

    const clean = 'https://Example.test?region=us&filter=a%20b';
    expect(portableProviderBaseUrl(clean)).toBe(clean);
    expect(portableProviderBaseUrl('https://username@Example.test/v1')).toBe('https://Example.test/v1');
    expect(() => portableProviderBaseUrl('password=synthetic-secret')).toThrow('Provider endpoint URL is invalid for export');
  });

  it('neutralizes credential-bearing keys, cyclic values, text fields, structured content, and oversized stream parts', () => {
    const parts = [
      { type: 'tool-call', toolCallId: 't1', toolName: 'http', input: { authorization: 'Bearer abcdefghijklmnop', url: 'https://api.example.com' } },
      { type: 'tool-result', toolCallId: 't1', output: { secret: 'sk-abcdefghijklmnop123456', ok: true } },
    ];
    const sanitized = portableStreamParts(parts)!;
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('Bearer abcdefghijklmnop');
    expect(serialized).not.toContain('sk-abcdefghijklmnop123456');
    expect(sanitized.map((part) => part.type)).toEqual(['tool-call', 'tool-result']);
    expect((sanitized[1]!.output as { ok: boolean }).ok).toBe(true);

    expect(portableStreamParts(null)).toBeUndefined();
    expect(portableStreamParts([])).toBeUndefined();

    const cyclic: Record<string, unknown> = { type: 'tool-call' };
    cyclic.self = cyclic;
    const result = sanitizeHarnessPortableValue(cyclic) as Record<string, unknown>;
    expect(result.type).toBe('tool-call');
    expect(result.self).toBe('<redacted>');

    expect(sanitizeHarnessText('here is my authorization: Bearer abcdefghijklmnop token')).not.toContain('abcdefghijklmnop');
    expect(sanitizeHarnessText(null)).toBeNull();
    expect(sanitizeHarnessText('all good here')).toBe('all good here');

    const content = [
      { type: 'text', text: 'password: hunter2trailingsecret' },
      { type: 'file', authorization: 'Bearer abcdefghijklmnop', name: 'notes.txt' },
    ];
    expect(JSON.stringify(portableMessageContent(content))).not.toContain('abcdefghijklmnop');
    expect(portableMessageContent('just text')).toBe('just text');

    const huge = [{ type: 'tool-result', output: { blob: 'x'.repeat(300 * 1024) } }];
    const omitted = portableStreamParts(huge)!;
    expect(omitted).toHaveLength(1);
    expect(omitted[0]!.type).toBe(OMITTED_STREAM_PART_TYPE);
    expect(omitted[0]!.originalPartCount).toBe(1);
  });
});
