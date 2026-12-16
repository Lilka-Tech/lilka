import { Injectable } from '@nestjs/common';
import { SafeStoragePort } from '../../domain/ports/safe-storage.port';
import { ElectronSafeStorageAdapter } from './electron-safe-storage.adapter';
import { decryptWithLocalAesKey, isLocalAesCiphertext, LocalAesSafeStorageAdapter } from './local-aes-safe-storage.helper';

/**
 * Prefers Electron OS keychain encryption; when unavailable (Bun dev server, tests), falls back to
 * AES-GCM with a machine-local key under ~/.config/lilkatech/lilka — never plaintext at rest (SEC-15).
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
