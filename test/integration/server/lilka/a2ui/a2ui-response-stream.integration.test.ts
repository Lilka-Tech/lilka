import { describe, expect, test } from 'bun:test';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { A2uiResponseStreamService } from '@/server/lilka/messages/domain/services/a2ui-response-stream.service';

describe('A2uiResponseStreamService integration', () => {
  const service = new A2uiResponseStreamService(new A2uiMessageValidationService());

  test('streams validated messages from incremental text', () => {
    const extractor = service.createExtractor();
    const sample = [
      'Intro\n```a2ui-jsonl\n',
      JSON.stringify({
        version: 'v0.9',
        createSurface: { surfaceId: 'demo', catalogId: 'https://a2ui.org/basic_catalog/v0.9' },
      }),
      '\n```\n',
    ].join('');
    const chunks = service.pushTextDelta(extractor, sample);
    expect(chunks.some((c) => c.type === 'a2ui-message')).toBe(true);
    expect(chunks.some((c) => c.type === 'text-delta' && c.text.includes('Intro'))).toBe(true);
  });
});
