import { expect, it } from 'bun:test';
import pino from 'pino';
import { localHttpLogRedaction } from '@/server/shared/helpers/local-http-log-redaction';

it('redacts capture credentials and evidence from real Pino output including child request bindings', () => {
  const lines: string[] = [];
  const logger = pino(
    { redact: localHttpLogRedaction },
    {
      write: (line: string) => {
        lines.push(line);
      },
    },
  );
  logger
    .child({
      req: {
        method: 'POST',
        headers: { 'x-lilka-history-token': 'secret-token', authorization: 'private-auth', cookie: 'private-cookie' },
        body: { text: 'private-screen', screenshot: 'private-image' },
      },
    })
    .info('request completed');
  const output = lines.join('');
  for (const secret of ['secret-token', 'private-auth', 'private-cookie', 'private-screen', 'private-image']) expect(output).not.toContain(secret);
  expect(output).toContain('[REDACTED]');
  expect(output).toContain('request completed');
});
