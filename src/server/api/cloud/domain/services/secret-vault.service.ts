import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';

export abstract class SecretVaultPort {
  abstract put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string>;
  abstract get(vaultRef: string): Promise<string>;
  abstract delete(vaultRef: string): Promise<void>;
}

/** Development adapter. Production must bind SecretVaultPort to a managed KMS/vault adapter. */
@Injectable()
export class EncryptedEnvironmentVault extends SecretVaultPort {
  private readonly values = new Map<string, string>();

  async put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string> {
    const key = this.key();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const ref = `vault://${tenantId}/${secretId}/${version}`;
    this.values.set(ref, [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.'));
    return ref;
  }

  async get(vaultRef: string): Promise<string> {
    const envelope = this.values.get(vaultRef);
    if (!envelope) throw new Error('Secret value is unavailable');
    const [iv, tag, encrypted] = envelope.split('.').map((part) => Buffer.from(part, 'base64url'));
    const decipher = createDecipheriv('aes-256-gcm', this.key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  }

  async delete(vaultRef: string): Promise<void> {
    this.values.delete(vaultRef);
  }

  private key(): Buffer {
    const encoded = process.env.CLOUD_VAULT_MASTER_KEY;
    if (!encoded) throw new Error('CLOUD_VAULT_MASTER_KEY is required for the development vault');
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32) throw new Error('CLOUD_VAULT_MASTER_KEY must decode to 32 bytes');
    return key;
  }
}

/** Persistent local adapter for self-hosted single-node environments. The master key is never stored beside ciphertext. */
export class EncryptedFileVault extends SecretVaultPort {
  constructor(
    private readonly root: string,
    private readonly masterKey: Buffer,
  ) {
    super();
    if (!path.isAbsolute(root)) throw new Error('Vault root must be absolute');
    if (masterKey.length !== 32) throw new Error('Vault master key must contain 32 bytes');
  }

  async put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string> {
    const ref = `file-vault://${this.safe(tenantId)}/${this.safe(secretId)}/${version}`;
    const target = this.pathFor(ref);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, iv);
    cipher.setAAD(Buffer.from(ref));
    const body = Buffer.concat([iv, cipher.update(plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()]);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporary, body, { mode: 0o600, flag: 'wx' });
    await rename(temporary, target);
    return ref;
  }

  async get(vaultRef: string): Promise<string> {
    const body = await readFile(this.pathFor(vaultRef));
    if (body.length < 29) throw new Error('Invalid vault envelope');
    const iv = body.subarray(0, 12);
    const tag = body.subarray(body.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', this.masterKey, iv);
    decipher.setAAD(Buffer.from(vaultRef));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body.subarray(12, -16)), decipher.final()]).toString('utf8');
  }

  async delete(vaultRef: string): Promise<void> {
    await unlink(this.pathFor(vaultRef)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  private pathFor(ref: string): string {
    if (!ref.startsWith('file-vault://')) throw new Error('Unsupported vault reference');
    const digest = createHash('sha256').update(ref).digest('hex');
    return path.join(this.root, digest.slice(0, 2), digest);
  }

  private safe(value: string): string {
    if (!/^[a-zA-Z0-9:_-]{1,128}$/.test(value)) throw new Error('Invalid vault identity');
    return value;
  }
}

export function createConfiguredSecretVault(): SecretVaultPort {
  const root = process.env.CLOUD_VAULT_PATH;
  if (!root) return new EncryptedEnvironmentVault();
  const encoded = process.env.CLOUD_VAULT_MASTER_KEY;
  if (!encoded) throw new Error('CLOUD_VAULT_MASTER_KEY is required for the file vault');
  return new EncryptedFileVault(root, Buffer.from(encoded, 'base64'));
}

export interface WorkloadSecretToken {
  token: string;
  tenantId: string;
  runId: string;
  expiresAt: Date;
}

@Injectable()
export class WorkloadSecretBroker {
  private readonly tokens = new Map<string, WorkloadSecretToken>();

  issue(tenantId: string, runId: string, ttlMs = 60_000): WorkloadSecretToken {
    const issued = { token: randomBytes(32).toString('base64url'), tenantId, runId, expiresAt: new Date(Date.now() + ttlMs) };
    this.tokens.set(issued.token, issued);
    return issued;
  }

  consume(token: string, tenantId: string, runId: string): void {
    const issued = this.tokens.get(token);
    this.tokens.delete(token);
    if (!issued || issued.tenantId !== tenantId || issued.runId !== runId || issued.expiresAt <= new Date()) throw new Error('Invalid workload secret token');
  }

  revokeRun(runId: string): void {
    for (const [token, issued] of this.tokens) if (issued.runId === runId) this.tokens.delete(token);
  }
}
