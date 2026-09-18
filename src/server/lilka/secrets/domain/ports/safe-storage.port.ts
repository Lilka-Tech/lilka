/**
 * Abstraction over the OS keychain-backed encryption provider (Electron safeStorage). Injected so
 * the cache service can be unit-tested without a live Electron runtime, and so the "unavailable"
 * branch (SEC-15) is exercisable with a mock.
 */
export abstract class SafeStoragePort {
  /** True only when the OS keychain is available to protect secrets at rest. */
  abstract isEncryptionAvailable(): boolean;
  /** Encrypts plaintext, returning base64 ciphertext. Must only be called when available. */
  abstract encryptString(plaintext: string): string;
  /** Decrypts base64 ciphertext produced by encryptString. */
  abstract decryptString(base64Ciphertext: string): string;
}
