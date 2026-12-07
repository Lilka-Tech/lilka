import path from 'node:path';
import { EncryptedFileVault } from '@/server/api/shared/secrets/secret-vault.service';
import { SecretVaultPort } from '@/server/shared/ports/secret-vault.port';

export class TenantFileVault extends SecretVaultPort {
  private readonly vaults = new Map<string, EncryptedFileVault>();

  constructor(root: string, encodedKeys: unknown) {
    super();
    if (!path.isAbsolute(root)) throw new Error('Vault root must be absolute');
    if (!encodedKeys || typeof encodedKeys !== 'object' || Array.isArray(encodedKeys)) throw new Error('Invalid tenant vault key map');
    const keys = new Set<string>();
    for (const [tenantId, encoded] of Object.entries(encodedKeys)) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(tenantId) || typeof encoded !== 'string') throw new Error('Invalid tenant vault binding');
      const key = Buffer.from(encoded, 'base64');
      const canonical = key.toString('base64');
      if (keys.has(canonical)) throw new Error('Tenant vault keys must be distinct');
      keys.add(canonical);
      this.vaults.set(tenantId, new EncryptedFileVault(path.join(root, tenantId), key));
    }
  }

  override referenceFor(tenantId: string, storageId: string, version: number): string {
    return this.requireVault(tenantId).referenceFor(tenantId, storageId, version);
  }

  async put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string> {
    return this.requireVault(tenantId).put(tenantId, secretId, version, plaintext);
  }

  async get(vaultRef: string): Promise<string> {
    return this.forReference(vaultRef).get(vaultRef);
  }

  async delete(vaultRef: string): Promise<void> {
    await this.forReference(vaultRef).delete(vaultRef);
  }

  private forReference(ref: string): EncryptedFileVault {
    const tenantId = /^file-vault:\/\/([a-zA-Z0-9_-]{1,128})\/[a-zA-Z0-9:_-]{1,128}\/[1-9]\d*$/.exec(ref)?.[1];
    if (!tenantId) throw new Error('Invalid tenant vault reference');
    return this.requireVault(tenantId);
  }

  private requireVault(tenantId: string): EncryptedFileVault {
    const vault = this.vaults.get(tenantId);
    if (!vault) throw new Error('Tenant vault is not configured');
    return vault;
  }
}
