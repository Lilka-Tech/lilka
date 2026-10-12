import { expect, it } from 'bun:test';
import { isValidLocalSecretName, normalizeLocalSecretName } from '@/server/lilka/secrets/domain/local-secret-name';

it('accepts arbitrary display names after trimming', () => {
  expect(normalizeLocalSecretName('  openai api key  ')).toBe('openai api key');
  expect(isValidLocalSecretName('openai api key')).toBe(true);
});

it('rejects empty names after normalization', () => {
  expect(normalizeLocalSecretName('   ')).toBe('');
  expect(isValidLocalSecretName('')).toBe(false);
});
