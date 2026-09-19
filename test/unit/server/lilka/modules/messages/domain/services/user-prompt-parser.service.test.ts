import { describe, expect, it } from 'bun:test';
import { UserPromptParserService } from '@/server/lilka/messages/domain/services/user-prompt-parser.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UserPromptParserService', () => {
  it('parses plain text prompt without files', () => {
    const parser = new UserPromptParserService(createPinoLoggerMock() as any);
    const parts = parser.parse('hello world');

    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe('text');
    expect((parts[0] as any).text).toBe('hello world');
  });

  it('preserves relative memory and tool argument paths instead of inventing an absolute attachment', () => {
    const parser = new UserPromptParserService(createPinoLoggerMock() as any);
    const prompt = 'Persist memory with arguments.path=notes/persisted-agent-token.md and inspect src/server/main.ts.';
    expect(parser.parse(prompt)).toEqual([{ type: 'text', text: prompt }]);
  });

  it('continues to recognize explicitly rooted attachments', () => {
    const parser = new UserPromptParserService(createPinoLoggerMock() as any);
    const parts = parser.parse('Read /tmp/report.md and ./notes.txt');
    expect(parts.filter((part) => part.type === 'file').map((part) => part.url)).toEqual(['/tmp/report.md', './notes.txt']);
    expect(parts[0]).toEqual({ type: 'text', text: 'Read and' });
  });

  it('does not duplicate a URL as a partial path attachment', () => {
    const parser = new UserPromptParserService(createPinoLoggerMock() as any);
    expect(parser.parse('Read https://example.test/docs/report.md')).toEqual([
      { type: 'text', text: 'Read' },
      { type: 'file', mediaType: 'text/markdown', url: 'https://example.test/docs/report.md', delivery: 'text' },
    ]);
  });
});
