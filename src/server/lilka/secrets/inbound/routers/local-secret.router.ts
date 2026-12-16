import { BadRequestException } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { LocalSecretVaultService } from '../../domain/services/local-secret-vault.service';
import {
  CreateLocalUserProjectSecretSchema,
  LocalSecretListSchema,
  LocalUserProjectScopeSchema,
  ProjectEnvInfoSchema,
  QueryScopedSecretsStatusInputSchema,
  RevealLocalSecretResponseSchema,
  RevokeLocalUserProjectSecretSchema,
  SaveScopedSecretsInputSchema,
  SaveScopedSecretsResponseSchema,
  ScopedSecretsStatusResponseSchema,
  UpsertLocalUserProjectSecretSchema,
} from '../dtos/local-secret.dto';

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

  @Mutation({ input: UpsertLocalUserProjectSecretSchema, output: LocalSecretListSchema.element })
  async upsertUserProjectSecret(@Input() input: z.infer<typeof UpsertLocalUserProjectSecretSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.vault.upsertUserProjectSecret(principalId, input.projectId, input.name, input.value);
  }

  @Query({ input: LocalUserProjectScopeSchema, output: ProjectEnvInfoSchema })
  async getProjectEnvInfo(@Input() input: z.infer<typeof LocalUserProjectScopeSchema>) {
    const principalId = await this.vault.resolvePrincipalId();
    return this.vault.getProjectEnvInfo(principalId, input.projectId);
  }

  @Query({ input: QueryScopedSecretsStatusInputSchema, output: ScopedSecretsStatusResponseSchema })
  async queryScopedSecretsStatus(@Input() input: z.infer<typeof QueryScopedSecretsStatusInputSchema>) {
    const projectId = input.scope === 'project' ? input.projectId : undefined;
    if (projectId) {
      const principalId = await this.vault.resolvePrincipalId();
      const info = await this.vault.getProjectEnvInfo(principalId, projectId);
      const configuredSet = new Set(info.configuredKeys);
      const configuredNames = input.names?.length ? input.names.filter((name) => configuredSet.has(name)) : info.configuredKeys;
      return { scope: 'project' as const, targetPath: info.targetEnvPath, configuredNames };
    }
    const allNames = await this.vault.listUserEnvSecretNames();
    const configuredSet = new Set(allNames);
    const configuredNames = input.names?.length ? input.names.filter((name) => configuredSet.has(name)) : allNames;
    return { scope: 'user' as const, targetPath: this.vault.getUserEnvPath(), configuredNames };
  }

  @Mutation({ input: SaveScopedSecretsInputSchema, output: SaveScopedSecretsResponseSchema })
  async saveScopedSecrets(@Input() input: z.infer<typeof SaveScopedSecretsInputSchema>) {
    const record = Object.fromEntries(input.entries.map((entry) => [entry.name, entry.value]));
    if (input.scope === 'project') {
      if (!input.projectId) {
        throw new BadRequestException('projectId is required when saving project-scoped secrets.');
      }
      const principalId = await this.vault.resolvePrincipalId();
      const saved = await this.vault.upsertUserProjectSecrets(principalId, input.projectId, record);
      const paths = await this.vault.resolveProjectEnvPaths(principalId, input.projectId);
      return {
        scope: 'project' as const,
        targetPath: paths.envPath,
        savedNames: saved.map((item) => item.name),
      };
    }

    const savedNames = await this.vault.upsertUserEnvSecrets(record);
    return {
      scope: 'user' as const,
      targetPath: this.vault.getUserEnvPath(),
      savedNames,
    };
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
