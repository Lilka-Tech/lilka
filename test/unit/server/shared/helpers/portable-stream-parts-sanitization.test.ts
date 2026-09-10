import { expect, it } from 'bun:test';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import {
  OMITTED_STREAM_PART_TYPE,
  portableMessageContent,
  portableStreamParts,
  sanitizeHarnessPortableValue,
  sanitizeHarnessText,
} from '@/server/shared/helpers/project-snapshot-security.helper';

const security = new HarnessSecurityService();

it('neutralizes credential-bearing keys so the harness safety visitor accepts sanitized tool activity', () => {
  const parts = [
    { type: 'tool-call', toolCallId: 't1', toolName: 'http', input: { authorization: 'Bearer abcdefghijklmnop', url: 'https://api.example.com' } },
    { type: 'tool-result', toolCallId: 't1', output: { secret: 'sk-abcdefghijklmnop123456', ok: true } },
  ];
  // The raw activity would be rejected by the harness safety visitor.
  expect(() => security.assertSafeDocument(parts, 'raw')).toThrow();
  const sanitized = portableStreamParts(parts)!;
  // After sanitization it must pass, with the secret values gone.
  expect(() => security.assertSafeDocument(sanitized, 'sanitized')).not.toThrow();
  const serialized = JSON.stringify(sanitized);
  expect(serialized).not.toContain('Bearer abcdefghijklmnop');
  expect(serialized).not.toContain('sk-abcdefghijklmnop123456');
  // Structure and non-sensitive data are preserved.
  expect(sanitized.map((part) => part.type)).toEqual(['tool-call', 'tool-result']);
  expect((sanitized[1]!.output as { ok: boolean }).ok).toBe(true);
});

it('returns undefined for empty or nullish activity', () => {
  expect(portableStreamParts(null)).toBeUndefined();
  expect(portableStreamParts([])).toBeUndefined();
});

it('breaks cyclic values instead of looping', () => {
  const cyclic: Record<string, unknown> = { type: 'tool-call' };
  cyclic.self = cyclic;
  const result = sanitizeHarnessPortableValue(cyclic) as Record<string, unknown>;
  expect(result.type).toBe('tool-call');
  expect(result.self).toBe('<redacted>');
});

it('neutralizes free-text conversation fields that trip the harness credential heuristic', () => {
  // A plain user message that merely mentions a credential label would be
  // rejected by the harness safety visitor if written raw. The checkpoint path
  // must sanitize it so the conversation is never silently dropped.
  const risky = 'here is my authorization: Bearer abcdefghijklmnop token';
  expect(() => security.assertSafeDocument({ input: risky }, 'raw')).toThrow();
  const safe = sanitizeHarnessText(risky);
  expect(() => security.assertSafeDocument({ input: safe }, 'safe')).not.toThrow();
  // Null is preserved, non-secret text is kept verbatim.
  expect(sanitizeHarnessText(null)).toBeNull();
  expect(sanitizeHarnessText('all good here')).toBe('all good here');
});

it('sanitizes structured message content on both value and key axes', () => {
  const content = [
    { type: 'text', text: 'password: hunter2trailingsecret' },
    { type: 'file', authorization: 'Bearer abcdefghijklmnop', name: 'notes.txt' },
  ];
  expect(() => security.assertSafeDocument(content, 'raw')).toThrow();
  const safe = portableMessageContent(content);
  expect(() => security.assertSafeDocument(safe, 'safe')).not.toThrow();
  // Plain-string content is handled too.
  expect(portableMessageContent('just text')).toBe('just text');
});

it('emits an explicit omission marker when tool activity exceeds the size cap', () => {
  const huge = [{ type: 'tool-result', output: { blob: 'x'.repeat(300 * 1024) } }];
  const result = portableStreamParts(huge)!;
  expect(result).toHaveLength(1);
  expect(result[0]!.type).toBe(OMITTED_STREAM_PART_TYPE);
  expect(result[0]!.originalPartCount).toBe(1);
});
