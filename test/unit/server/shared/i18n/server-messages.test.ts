import { describe, expect, test } from 'bun:test';
import { SERVER_MESSAGE_CATALOG } from '@/server/shared/i18n/server-message-catalog';
import { localizeServerError, serverMessage } from '@/server/shared/i18n/server-messages';

describe('product server messages', () => {
  test('all owned templates map to English with stable domain codes', () => {
    for (const entry of SERVER_MESSAGE_CATALOG) {
      const values = ['custom $& 🧪 conteúdo', 'second value', 'third value', 'fourth value'];
      const source = entry.source.replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? 'value');
      const expected = entry.en.replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? 'value');
      expect(localizeServerError(source).message).toBe(expected);
      expect(localizeServerError(source).domainCode).toBeDefined();
      expect(serverMessage(entry.key, values)).toBe(expected);
    }
  });
  test('unknown diagnostics and user content remain unchanged', () => {
    for (const message of ['Meu texto personalizado 🧪', 'Provider disconnected: custom diagnostic', 'x'.repeat(17000)]) {
      expect(localizeServerError(message)).toEqual({ message });
    }
  });
});
