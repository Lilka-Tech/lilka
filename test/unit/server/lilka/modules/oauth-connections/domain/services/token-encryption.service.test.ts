import { describe, expect, it } from 'bun:test';
import { decryptToken, encryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';

describe('TokenEncryptionService', () => {
  it('encryptToken returns a base64 string', () => {
    const result = encryptToken('test-token');
    expect(() => Buffer.from(result, 'base64')).not.toThrow();
    expect(result).toMatch(/^[A-Za-z0-9+/=]+$/);
  });

  it('roundtrip: decryptToken(encryptToken(x)) === x', () => {
    const plaintext = 'sk-super-secret-api-key-12345';
    const encrypted = encryptToken(plaintext);
    expect(decryptToken(encrypted)).toBe(plaintext);
  });

  it('two encryptions of the same value produce different ciphertexts (random IV)', () => {
    const plaintext = 'same-value';
    const a = encryptToken(plaintext);
    const b = encryptToken(plaintext);
    expect(a).not.toBe(b);
    // Both still decrypt to the same value
    expect(decryptToken(a)).toBe(plaintext);
    expect(decryptToken(b)).toBe(plaintext);
  });
});
