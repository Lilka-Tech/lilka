import { describe, expect, it } from 'bun:test';
import { DesktopSafeStorageAdapter } from '@/server/lilka/secrets/outbound/adapters/desktop-safe-storage.adapter';
import { isLocalAesCiphertext } from '@/server/lilka/secrets/outbound/adapters/local-aes-safe-storage.helper';

describe('DesktopSafeStorageAdapter', () => {
  it('encrypts with the local AES fallback when Electron safeStorage is unavailable', () => {
    const adapter = new DesktopSafeStorageAdapter();
    expect(adapter.isEncryptionAvailable()).toBe(true);
    const ciphertext = adapter.encryptString('desktop-secret');
    expect(isLocalAesCiphertext(ciphertext)).toBe(true);
    expect(adapter.decryptString(ciphertext)).toBe('desktop-secret');
  });
});
