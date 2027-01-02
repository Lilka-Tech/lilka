import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';
import { SafeStoragePort } from '../../domain/ports/safe-storage.port';

/** Distinguishes local AES ciphertext from Electron safeStorage payloads. */
export const LOCAL_SECRET_CIPHERTEXT_PREFIX = 'lk1:';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function resolveDefaultKeyPath(): string {
  return path.join(resolveLilkaDataDirectory(), '.local-secret-cache-key');
}

export function isLocalAesCiphertext(ciphertext: string): boolean {
  return ciphertext.startsWith(LOCAL_SECRET_CIPHERTEXT_PREFIX);
}

function getOrCreateKey(keyPath?: string): Buffer {
  const resolvedPath = keyPath ?? resolveDefaultKeyPath();
  try {
    const existing = fs.readFileSync(resolvedPath);
    if (existing.length === 32) return existing;
  } catch {
    /* create below */
  }
  const key = randomBytes(32);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(resolvedPath, key, { mode: 0o600 });
  return key;
}

export function encryptWithLocalAesKey(plaintext: string, keyPath?: string): string {
  const key = getOrCreateKey(keyPath);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return LOCAL_SECRET_CIPHERTEXT_PREFIX + Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptWithLocalAesKey(ciphertext: string, keyPath?: string): string {
  if (!isLocalAesCiphertext(ciphertext)) throw new Error('Not a local AES secret ciphertext');
  const key = getOrCreateKey(keyPath);
  const data = Buffer.from(ciphertext.slice(LOCAL_SECRET_CIPHERTEXT_PREFIX.length), 'base64');
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

/** AES-GCM fallback when Electron safeStorage is unavailable (dev server / tests). */
export class LocalAesSafeStorageAdapter extends SafeStoragePort {
  constructor(private readonly keyPath?: string) {
    super();
  }

  isEncryptionAvailable(): boolean {
    try {
      getOrCreateKey(this.keyPath);
      return true;
    } catch {
      return false;
    }
  }

  encryptString(plaintext: string): string {
    return encryptWithLocalAesKey(plaintext, this.keyPath);
  }

  decryptString(ciphertext: string): string {
    return decryptWithLocalAesKey(ciphertext, this.keyPath);
  }
}
