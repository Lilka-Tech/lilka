import { Injectable } from '@nestjs/common';
import { SafeStoragePort } from '../../domain/ports/safe-storage.port';
import { decryptWithLocalAesKey, isLocalAesCiphertext } from './local-aes-safe-storage.helper';
import { LocalAesSafeStorageAdapter } from './local-aes-safe-storage.helper';
import { ElectronSafeStorageAdapter } from './electron-safe-storage.adapter';

/**
 * Prefers Electron OS keychain encryption; when unavailable (Bun dev server, tests), falls back to
 * AES-GCM with a machine-local key under ~/.lilka — never plaintext at rest (SEC-15).
 */
@Injectable()
export class DesktopSafeStorageAdapter extends SafeStoragePort {
  private readonly electron = new ElectronSafeStorageAdapter();
  private readonly local = new LocalAesSafeStorageAdapter();

  isEncryptionAvailable(): boolean {
    return this.electron.isEncryptionAvailable() || this.local.isEncryptionAvailable();
  }

  encryptString(plaintext: string): string {
    if (this.electron.isEncryptionAvailable()) return this.electron.encryptString(plaintext);
    return this.local.encryptString(plaintext);
  }

  decryptString(ciphertext: string): string {
    if (isLocalAesCiphertext(ciphertext)) return decryptWithLocalAesKey(ciphertext);
    return this.electron.decryptString(ciphertext);
  }
}
