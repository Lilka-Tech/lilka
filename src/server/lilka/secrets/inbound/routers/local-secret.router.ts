import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { InjectDataSource } from '@nestjs/typeorm';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DOTAGENTS_DIR } from '@/server/shared/dotagents';
import { LocalSecretVaultService } from '../../domain/services/local-secret-vault.service';
import {
  CreateLocalUserProjectSecretSchema,
  LocalSecretListSchema,
  LocalUserProjectScopeSchema,
  ProjectEnvInfoSchema,
  RevealLocalSecretResponseSchema,
  RevokeLocalUserProjectSecretSchema,
  UpsertLocalUserProjectSecretSchema,
} from '../dtos/local-secret.dto';

@Router()
export class LocalSecretRouter {
  constructor(
    private readonly vault: LocalSecretVaultService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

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
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: input.projectId as never });
    const root = project?.localFolderPath?.trim();
    if (!root) return { envPath: null, examplePath: null, requiredKeys: [], missingKeys: [] };
    const envPath = join(root, DOTAGENTS_DIR, '.env');
    const examplePath = join(root, DOTAGENTS_DIR, '.env.example');
    const env = await readFile(envPath, 'utf8').catch(() => null);
    const example = await readFile(examplePath, 'utf8').catch(() => null);
    const keys = (content: string | null) => (content ? [...content.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((match) => match[1]!) : []);
    const requiredKeys = keys(example);
    const present = new Set(keys(env));
    const exists = await access(envPath)
      .then(() => true)
      .catch(() => false);
    return {
      envPath: exists ? envPath : null,
      examplePath: example !== null ? examplePath : null,
      requiredKeys,
      missingKeys: requiredKeys.filter((key) => !present.has(key)),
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
