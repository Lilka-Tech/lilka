import { z } from 'zod';
import { HarnessReferenceAliasesSchema } from './harness-reference-aliases.schema';

export const HARNESS_MANIFEST_VERSION = 2 as const;
export const HARNESS_DOCUMENT_VERSION = 1 as const;
/** Workspace-embedded portable root (v0). Legacy harness data may still live in `.lilka` until migration. */
export const HARNESS_DIRECTORY_NAME = '.agents' as const;

export const WorkspaceRepositoryRoleSchema = z.enum(['code', 'workspace-control', 'workspace-files']);
export type WorkspaceRepositoryRole = z.infer<typeof WorkspaceRepositoryRoleSchema>;

const PortableIdSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, 'Use a stable lowercase id containing only letters, numbers, dots, underscores and dashes');

const PortableRelativePathSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine((value) => !value.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(value) && !value.split(/[\\/]/).includes('..'), {
    message: 'Path must be relative and cannot escape the project root',
  });

const GitRemoteSchema = z.object({
  name: PortableIdSchema.default('origin'),
  url: z.string().min(1).max(2048),
});

export const WorkspaceManifestV1Schema = z
  .object({
    schemaVersion: z.literal(HARNESS_DOCUMENT_VERSION),
    repositories: z
      .array(
        z.object({
          id: PortableIdSchema,
          role: WorkspaceRepositoryRoleSchema.default('code'),
          path: PortableRelativePathSchema,
          remotes: z.array(GitRemoteSchema).max(8).default([]),
          defaultBranch: z.string().min(1).max(256).nullable().optional(),
        }),
      )
      .max(64)
      .default([]),
  })
  .strict()
  .superRefine((value, context) => {
    const ids = new Set<string>();
    const paths = new Set<string>();
    for (const repository of value.repositories) {
      if (ids.has(repository.id)) context.addIssue({ code: 'custom', message: `Duplicate repository id: ${repository.id}` });
      if (paths.has(repository.path)) context.addIssue({ code: 'custom', message: `Duplicate repository path: ${repository.path}` });
      ids.add(repository.id);
      paths.add(repository.path);
    }
  });

export const HarnessTrustDecisionSchema = z.enum(['trusted', 'review-required', 'rejected']);
export type HarnessTrustDecision = z.infer<typeof HarnessTrustDecisionSchema>;

export const HarnessResourceTypeSchema = z.enum([
  'acp-provider',
  'decision-model',
  'provider',
  'model',
  'agent',
  'agency',
  'skill',
  'command',
  'mcp',
  'trigger',
  'memory',
  'recording',
  'plugin',
  'tool',
  'tool-pack',
  'behavior',
  'workspace',
]);
export type HarnessResourceType = z.infer<typeof HarnessResourceTypeSchema>;

export const HarnessResourceReferenceSchema = z.object({
  id: PortableIdSchema,
  path: PortableRelativePathSchema,
  digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .nullable()
    .optional(),
});

export const HarnessManifestV1Schema = z
  .object({
    schemaVersion: z.literal(HARNESS_DOCUMENT_VERSION),
    project: z.object({
      id: PortableIdSchema,
      /**
       * Stable provenance marker: the originating project's local database id.
       * Optional for backward compatibility with manifests written before the
       * dedicated-harness model. Used to detect a harness whose origin project
       * differs from the one currently adopting it.
       */
      originId: z.string().min(1).max(200).nullable().optional(),
      name: z.string().min(1).max(100),
      description: z.string().max(500).nullable().optional(),
    }),
    referenceAliases: HarnessReferenceAliasesSchema.optional(),
    resources: z.partialRecord(HarnessResourceTypeSchema, z.array(HarnessResourceReferenceSchema).max(10_000)).default({}),
    trust: z
      .object({
        executableChanges: z.enum(['project-consent', 'review-required']).default('project-consent'),
        externalLinks: z.enum(['project-consent', 'review-required']).default('project-consent'),
      })
      .default({ executableChanges: 'project-consent', externalLinks: 'project-consent' }),
  })
  .strict();

export const HarnessManifestV2Schema = HarnessManifestV1Schema.extend({ schemaVersion: z.literal(HARNESS_MANIFEST_VERSION) });
export const HarnessManifestSchema = z
  .union([HarnessManifestV2Schema, HarnessManifestV1Schema])
  .transform((value): z.infer<typeof HarnessManifestV2Schema> => (value.schemaVersion === 1 ? { ...value, schemaVersion: 2 } : value));

export const HarnessEventTypeSchema = z.enum(['conversation', 'task', 'task-comment', 'trace', 'improvement']);
export type HarnessEventType = z.infer<typeof HarnessEventTypeSchema>;

export const HarnessEventV1Schema = z
  .object({
    schemaVersion: z.literal(HARNESS_DOCUMENT_VERSION),
    id: z.uuid(),
    type: HarnessEventTypeSchema,
    projectRef: PortableIdSchema,
    entityRef: z.string().min(1).max(512),
    occurredAt: z.iso.datetime(),
    checkpoint: z.enum(['completed', 'failed', 'cancelled', 'manual']),
    payload: z.record(z.string().max(256), z.unknown()),
  })
  .strict();

export const HarnessLockV1Schema = z
  .object({
    schemaVersion: z.literal(HARNESS_DOCUMENT_VERSION),
    generatedAt: z.iso.datetime(),
    lilkaVersion: z.string().min(1).max(100),
    repositories: z.record(PortableIdSchema, z.object({ revision: z.string().max(512), branch: z.string().max(256).nullable().optional() })).default({}),
    packages: z.record(PortableIdSchema, z.object({ version: z.string().max(100), digest: z.string().regex(/^[a-f0-9]{64}$/i) })).default({}),
  })
  .strict();

export const HarnessReconciliationResultSchema = z.object({
  decisionBindings: z
    .array(z.object({ ref: z.string(), name: z.string(), backendKind: z.string(), externalModelId: z.string(), localId: z.uuid().nullable() }))
    .optional(),
  acpBindings: z.array(z.object({ ref: z.string(), name: z.string(), localId: z.uuid().nullable() })).optional(),
  created: z.array(z.string()),
  updated: z.array(z.string()),
  archived: z.array(z.string()),
  conflicts: z.array(z.object({ path: z.string(), message: z.string() })),
  pendingReview: z.array(z.object({ path: z.string(), reason: z.string() })),
  rejected: z.array(z.object({ path: z.string(), reason: z.string() })),
});
export type HarnessReconciliationResult = z.infer<typeof HarnessReconciliationResultSchema>;

export type WorkspaceManifestV1 = z.infer<typeof WorkspaceManifestV1Schema>;
export type HarnessManifestV1 = z.infer<typeof HarnessManifestV1Schema>;
export type HarnessManifestV2 = z.infer<typeof HarnessManifestV2Schema>;
export type HarnessEventV1 = z.infer<typeof HarnessEventV1Schema>;
export type HarnessLockV1 = z.infer<typeof HarnessLockV1Schema>;
