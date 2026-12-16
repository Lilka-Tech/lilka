import { z } from 'zod';
import { isValidLocalSecretName, normalizeLocalSecretName } from '../../domain/local-secret-name';

export const LocalSecretNameSchema = z
  .string()
  .transform((value) => normalizeLocalSecretName(value))
  .refine(isValidLocalSecretName, { message: 'Secret name cannot be empty.' })
  .pipe(z.string().max(128));

export const LocalSecretMetaSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});

export const LocalSecretListSchema = z.array(LocalSecretMetaSchema);

export const LocalUserProjectScopeSchema = z.object({
  projectId: z.string().uuid(),
});

export const CreateLocalUserProjectSecretSchema = z.object({
  projectId: z.string().uuid(),
  name: LocalSecretNameSchema,
  value: z.string().min(1).max(100_000),
});

export const RevokeLocalUserProjectSecretSchema = z.object({
  projectId: z.string().uuid(),
  secretId: z.string().uuid(),
});

export const RevealLocalSecretResponseSchema = z.object({
  value: z.string(),
});

export const UpsertLocalUserProjectSecretSchema = CreateLocalUserProjectSecretSchema;

export const ProjectEnvInfoSchema = z.object({
  envPath: z.string().nullable(),
  targetEnvPath: z.string().nullable().optional(),
  examplePath: z.string().nullable(),
  requiredKeys: z.array(z.string()),
  missingKeys: z.array(z.string()),
  configuredKeys: z.array(z.string()).optional(),
});

export const SecretStorageScopeSchema = z.enum(['project', 'user']);

export const SaveScopedSecretsInputSchema = z.object({
  scope: SecretStorageScopeSchema.default('project'),
  projectId: z.string().uuid().optional(),
  entries: z
    .array(
      z.object({
        name: LocalSecretNameSchema,
        value: z.string().min(1).max(100_000),
      }),
    )
    .min(1)
    .max(50),
});

export const SaveScopedSecretsResponseSchema = z.object({
  scope: SecretStorageScopeSchema,
  targetPath: z.string(),
  savedNames: z.array(z.string()),
});

export const QueryScopedSecretsStatusInputSchema = z.object({
  scope: SecretStorageScopeSchema.default('project'),
  projectId: z.string().uuid().optional(),
  names: z.array(LocalSecretNameSchema).max(100).optional(),
});

export const ScopedSecretsStatusResponseSchema = z.object({
  scope: SecretStorageScopeSchema,
  targetPath: z.string(),
  configuredNames: z.array(z.string()),
});
