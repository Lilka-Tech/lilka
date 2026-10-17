import { Injectable, Optional } from '@nestjs/common';
import { SafeStoragePort } from '../../domain/ports/safe-storage.port';

type ElectronSafeStorage = {
  isEncryptionAvailable(): boolean;
  encryptString(plaintext: string): Buffer;
  decryptString(ciphertext: Buffer): string;
};

/**
 * Bridges the domain SafeStoragePort to Electron's main-process `safeStorage`. Loaded lazily so the
 * server can boot outside an Electron runtime; when Electron is absent, encryption reports as
 * unavailable and the cache service refuses to persist plaintext (SEC-15).
 */
@Injectable()
export class ElectronSafeStorageAdapter extends SafeStoragePort {
  private readonly safeStorage: ElectronSafeStorage | null;

  constructor(@Optional() safeStorage?: ElectronSafeStorage | null) {
    super();
    this.safeStorage = safeStorage ?? loadElectronSafeStorage();
  }

  isEncryptionAvailable(): boolean {
    try {
      return this.safeStorage?.isEncryptionAvailable() ?? false;
    } catch {
      return false;
    }
  }

  encryptString(plaintext: string): string {
    if (!this.safeStorage) throw new Error('safeStorage is unavailable');
    return this.safeStorage.encryptString(plaintext).toString('base64');
  }

  decryptString(base64Ciphertext: string): string {
    if (!this.safeStorage) throw new Error('safeStorage is unavailable');
    return this.safeStorage.decryptString(Buffer.from(base64Ciphertext, 'base64'));
  }
}

function loadElectronSafeStorage(): ElectronSafeStorage | null {
  // The npm Electron launcher can read files in the build checkout. Bun/Node
  // backends must never load it merely to discover that safeStorage is absent.
  if (!process.versions.electron) return null;
  try {
    // Resolved at runtime; absent in a non-Electron server/test process.
    const electron = require('electron') as { safeStorage?: ElectronSafeStorage };
    return electron.safeStorage ?? null;
  } catch {
    return null;
  }
}
