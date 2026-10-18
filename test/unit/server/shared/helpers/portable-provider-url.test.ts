import { expect, test } from 'bun:test';
import { portableProviderBaseUrl, redactProjectSnapshotValue } from '@/server/shared/helpers/project-snapshot-security.helper';

test('removes URL credentials and empties every sensitive query value without changing endpoint parameters', () => {
  const source = 'https://username:password@Example.test/v1/models?region=us&api_key=key&sig=signature&api%5Fkey=other&token=one&token=two&filter=a%20b#docs';
  const expected = 'https://Example.test/v1/models?region=us&api_key=&sig=&api%5Fkey=&token=&token=&filter=a%20b#docs';
  expect(portableProviderBaseUrl(source)).toBe(expected);
  expect(redactProjectSnapshotValue({ baseUrl: source })).toEqual({ baseUrl: expected });
});

test('preserves a nonsecret URL byte for byte and removes username-only authentication', () => {
  const source = 'https://Example.test?region=us&filter=a%20b';
  expect(portableProviderBaseUrl(source)).toBe(source);
  expect(portableProviderBaseUrl('https://username@Example.test/v1')).toBe('https://Example.test/v1');
});

test('refuses invalid URLs without including credential values in its error', () => {
  expect(() => portableProviderBaseUrl('password=synthetic-secret')).toThrow('Provider endpoint URL is invalid for export');
});
