import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  CreateLocalUserProjectSecretSchema,
  LocalSecretListSchema,
  LocalUserProjectScopeSchema,
  RevealLocalSecretResponseSchema,
  RevokeLocalUserProjectSecretSchema,
} from '../dtos/local-secret.dto';
import { LocalSecretVaultService } from '../../domain/services/local-secret-vault.service';

@Router()
export class LocalSecretRouter {
  constructor(private readonly vault: LocalSecretVaultService) {}

  @Query({ input: LocalUserProjectScopeSchema, output: LocalSecretListSchema })
  async listUserProjectSecrets(@Input() input: z.infer<typeof LocalUserProjectScopeSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.vault.listUserProjectSecrets(principalId, input.projectId);
  }

  @Mutation({ input: CreateLocalUserProjectSecretSchema, output: LocalSecretListSchema.element })
  async createUserProjectSecret(@Input() input: z.infer<typeof CreateLocalUserProjectSecretSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.vault.createUserProjectSecret(principalId, input.projectId, input.name, input.value);
  }

  @Mutation({ input: RevokeLocalUserProjectSecretSchema })
  async revokeUserProjectSecret(@Input() input: z.infer<typeof RevokeLocalUserProjectSecretSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    await this.vault.revokeUserProjectSecret(principalId, input.projectId, input.secretId);
    return { ok: true as const };
  }

  @Mutation({ input: RevokeLocalUserProjectSecretSchema, output: RevealLocalSecretResponseSchema })
  async revealUserProjectSecret(@Input() input: z.infer<typeof RevokeLocalUserProjectSecretSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    const value = await this.vault.revealUserProjectSecret(principalId, input.projectId, input.secretId);
    return { value };
  }
}
