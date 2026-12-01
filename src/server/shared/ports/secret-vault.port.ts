export abstract class SecretVaultPort {
  /** Side-effect-free preallocation. Unsupported adapters fail closed before writing. */
  referenceFor(_tenantId: string, _storageId: string, _version: number): string {
    throw new Error('Vault reference reservation is unsupported');
  }

  abstract put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string>;
  abstract get(vaultRef: string): Promise<string>;
  abstract delete(vaultRef: string): Promise<void>;
}
