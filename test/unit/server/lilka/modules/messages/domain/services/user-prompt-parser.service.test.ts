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
});
