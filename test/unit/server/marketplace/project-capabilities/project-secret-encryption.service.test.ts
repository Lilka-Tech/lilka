import { afterEach, describe, expect, it } from 'bun:test';
import { decryptProjectSecret, encryptProjectSecret } from '@server/api/project-capabilities/domain/services/project-secret-encryption.service';

describe('project secret encryption', () => {
  const originalKey = process.env.LILKA_PROJECT_SECRET_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.LILKA_PROJECT_SECRET_KEY;
    } else {
      process.env.LILKA_PROJECT_SECRET_KEY = originalKey;
    }
  });

  it('round-trips plaintext with env key', () => {
    process.env.LILKA_PROJECT_SECRET_KEY = 'test-project-secret-key';
    const encrypted = encryptProjectSecret('super-secret-value');
    expect(encrypted).not.toContain('super-secret-value');
    expect(decryptProjectSecret(encrypted)).toBe('super-secret-value');
  });

  it('round-trips plaintext with derived dev key fallback', () => {
    delete process.env.LILKA_PROJECT_SECRET_KEY;
    const encrypted = encryptProjectSecret('another-secret');
    expect(decryptProjectSecret(encrypted)).toBe('another-secret');
  });

  it('rejects invalid ciphertext format', () => {
    expect(() => decryptProjectSecret('not-valid')).toThrow('Invalid encrypted project secret format');
  });
});
