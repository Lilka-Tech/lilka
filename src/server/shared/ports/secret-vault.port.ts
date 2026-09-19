export abstract class SecretVaultPort {
  abstract put(tenantId: string, secretId: string, version: number, plaintext: string): Promise<string>;
  abstract get(vaultRef: string): Promise<string>;
  abstract delete(vaultRef: string): Promise<void>;
}
