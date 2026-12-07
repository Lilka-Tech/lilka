import { EncryptedEnvironmentVault, EncryptedFileVault, type SecretVaultPort } from './secret-vault.service';

export function createConfiguredSecretVault(): SecretVaultPort {
  const root = process.env.CLOUD_VAULT_PATH;
  if (!root) return new EncryptedEnvironmentVault();
  const encoded = process.env.CLOUD_VAULT_MASTER_KEY;
  if (!encoded) throw new Error('CLOUD_VAULT_MASTER_KEY is required for the file vault');
  return new EncryptedFileVault(root, Buffer.from(encoded, 'base64'));
}
