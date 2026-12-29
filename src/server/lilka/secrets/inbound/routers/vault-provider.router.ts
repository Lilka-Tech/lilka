import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ExternalVaultSyncService } from '../../domain/services/external-vault-sync.service';
import { LocalSecretVaultService } from '../../domain/services/local-secret-vault.service';
import { LocalUserProjectScopeSchema } from '../dtos/local-secret.dto';
import {
  BindProjectSecretInputSchema,
  ProjectSecretSyncStatusSchema,
  PullProjectSecretsInputSchema,
  PullProjectSecretsOutputSchema,
  PushProjectSecretInputSchema,
  PushProjectSecretOutputSchema,
  SaveVaultProviderConfigInputSchema,
  UnbindProjectSecretInputSchema,
  VaultFieldSummaryListSchema,
  VaultIdQuerySchema,
  VaultItemFieldsQuerySchema,
  VaultItemSummaryListSchema,
  VaultItemsQuerySchema,
  VaultProviderStatusSnapshotSchema,
  VaultSummaryListSchema,
} from '../dtos/vault-provider.dto';

@Router()
export class VaultProviderRouter {
  constructor(
    private readonly vault: LocalSecretVaultService,
    private readonly externalVaultSync: ExternalVaultSyncService,
  ) {}

  @Query({ output: VaultProviderStatusSnapshotSchema })
  async getProviderStatuses() {
    return this.externalVaultSync.getProviderStatuses();
  }

  @Mutation({ input: SaveVaultProviderConfigInputSchema, output: VaultProviderStatusSnapshotSchema })
  async saveProviderConfig(@Input() input: z.infer<typeof SaveVaultProviderConfigInputSchema>) {
    return this.externalVaultSync.saveProviderConfig(input);
  }

  @Query({ input: VaultIdQuerySchema, output: VaultSummaryListSchema })
  async listVaults(@Input() input: z.infer<typeof VaultIdQuerySchema>) {
    return this.externalVaultSync.listVaults(input?.providerId);
  }

  @Query({ input: VaultItemsQuerySchema, output: VaultItemSummaryListSchema })
  async listVaultItems(@Input() input: z.infer<typeof VaultItemsQuerySchema>) {
    return this.externalVaultSync.listVaultItems(input.providerId, input.vaultId);
  }

  @Query({ input: VaultItemFieldsQuerySchema, output: VaultFieldSummaryListSchema })
  async listItemFields(@Input() input: z.infer<typeof VaultItemFieldsQuerySchema>) {
    return this.externalVaultSync.listItemFields(input.providerId, input.itemId, input.vaultId);
  }

  @Query({ input: LocalUserProjectScopeSchema, output: ProjectSecretSyncStatusSchema })
  async getProjectSyncStatus(@Input() input: z.infer<typeof LocalUserProjectScopeSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.externalVaultSync.getProjectSyncStatus(principalId, input.projectId);
  }

  @Mutation({ input: BindProjectSecretInputSchema, output: ProjectSecretSyncStatusSchema })
  async bindProjectSecret(@Input() input: z.infer<typeof BindProjectSecretInputSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.externalVaultSync.bindProjectSecret(principalId, input.projectId, input);
  }

  @Mutation({ input: UnbindProjectSecretInputSchema, output: ProjectSecretSyncStatusSchema })
  async unbindProjectSecret(@Input() input: z.infer<typeof UnbindProjectSecretInputSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.externalVaultSync.unbindProjectSecret(principalId, input.projectId, input.key);
  }

  @Mutation({ input: PullProjectSecretsInputSchema, output: PullProjectSecretsOutputSchema })
  async pullProjectSecrets(@Input() input: z.infer<typeof PullProjectSecretsInputSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.externalVaultSync.pullProjectSecrets(principalId, input.projectId, input.keys);
  }

  @Mutation({ input: PushProjectSecretInputSchema, output: PushProjectSecretOutputSchema })
  async pushProjectSecret(@Input() input: z.infer<typeof PushProjectSecretInputSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.externalVaultSync.pushProjectSecret(principalId, input.projectId, input);
  }
}
