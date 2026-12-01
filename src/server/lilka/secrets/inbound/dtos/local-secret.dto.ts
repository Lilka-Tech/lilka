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
  examplePath: z.string().nullable(),
  requiredKeys: z.array(z.string()),
  missingKeys: z.array(z.string()),
});
