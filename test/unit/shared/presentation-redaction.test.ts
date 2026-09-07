import { expect, it } from 'bun:test';
import { formatProtectedToolPayload, redactPresentationText, redactPresentationValue } from '@/shared/helpers/presentation-redaction.helper';

it('redacts nested credentials and serialized payloads without changing the source or token counts', () => {
  const source = {
    inputTokens: 120,
    toolCallId: 'call-1',
    env: { OPENAI_API_KEY: 'environment-secret', DB_PASSWORD: 'database-secret' },
    input: { apiKey: 'short-secret', client_secret: 'another-secret' },
    echo: 'echoed short-secret',
    output: JSON.stringify({ authorization: 'Basic encoded-secret', rows: [{ password: 'with spaces' }] }),
  };
  const copy = structuredClone(source);
  const protectedValue = redactPresentationValue(source);
  const serialized = JSON.stringify(protectedValue);
  for (const secret of ['environment-secret', 'database-secret', 'short-secret', 'another-secret', 'encoded-secret', 'with spaces'])
    expect(serialized).not.toContain(secret);
  expect(protectedValue).toMatchObject({ inputTokens: 120, toolCallId: 'call-1' });
  expect(source).toEqual(copy);
});

it('protects plain text, incomplete streamed JSON, bearer credentials and signed URLs', () => {
  for (const text of [
    '{"password":"short-secret',
    'apiKey=short-secret',
    'OPENAI_API_KEY=short-secret',
    'Authorization: Basic short-secret',
    'https://example.test/file?access_token=short-secret',
    'https://name:short-secret@example.test',
    'Bearer short-secret',
  ])
    expect(redactPresentationText(text)).not.toContain('short-secret');
  const output = formatProtectedToolPayload('{"apiKey":"sk-QA_SYNTHETIC_SECRET_1234567890","ok":true}');
  expect(output).toContain('[REDACTED]');
  expect(output).toContain('"ok": true');
});
