import { z } from 'zod';
import { validateVaultReference } from '@/shared/vault-providers/vault-reference';
import { parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

const DOTAGENTS_SECRETS_MANIFEST_VERSION = 1 as const;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const SecretManifestEntrySchema = z
  .object({
    ref: z
      .string()
      .trim()
      .min(1)
      .max(1_024)
      .superRefine((value, ctx) => {
        const validation = validateVaultReference(value);
        if (!validation.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: validation.reason,
          });
        }
      }),
    provider: z.string().trim().min(1).max(128).optional(),
    required: z.boolean().optional(),
    description: z.string().trim().min(1).max(500).optional(),
  })
  .passthrough();

type SecretManifestEntry = z.infer<typeof SecretManifestEntrySchema>;

const DotAgentsSecretsManifestSchema = z
  .object({
    version: z.literal(DOTAGENTS_SECRETS_MANIFEST_VERSION).default(DOTAGENTS_SECRETS_MANIFEST_VERSION),
    provider: z.string().trim().min(1).max(128).optional(),
    vault: z.string().trim().min(1).max(256).optional(),
    entries: z.record(z.string().regex(ENV_KEY_PATTERN, 'Environment key must match /^[A-Za-z_][A-Za-z0-9_]*$/'), SecretManifestEntrySchema).default({}),
  })
  .passthrough();

export type DotAgentsSecretsManifest = z.infer<typeof DotAgentsSecretsManifestSchema>;

export function parseDotAgentsSecretsManifest(source: string | null | undefined): DotAgentsSecretsManifest {
  if (!source?.trim()) return DotAgentsSecretsManifestSchema.parse({});
  return DotAgentsSecretsManifestSchema.parse(parseYamlObject(source) ?? {});
}

export function serializeDotAgentsSecretsManifest(manifest: DotAgentsSecretsManifest): string {
  const validated = DotAgentsSecretsManifestSchema.parse(manifest);
  const sortedEntries: Record<string, SecretManifestEntry> = {};
  for (const key of Object.keys(validated.entries).sort((a, b) => a.localeCompare(b))) {
    sortedEntries[key] = validated.entries[key];
  }
  return serializeYamlObject({ ...validated, entries: sortedEntries });
}
