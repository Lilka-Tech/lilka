import { describe, expect, test } from 'bun:test';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';

describe('A2uiMessageValidationService', () => {
  const service = new A2uiMessageValidationService();

  test('accepts createSurface v0.9 message', () => {
    const result = service.validateWireMessage({
      version: 'v0.9',
      createSurface: { surfaceId: 'main', catalogId: 'https://a2ui.org/basic_catalog/v0.9' },
    });
    expect(result.ok).toBe(true);
  });

  test('rejects arbitrary JSON', () => {
    const result = service.validateWireMessage({ foo: 'bar' });
    expect(result.ok).toBe(false);
  });
});
