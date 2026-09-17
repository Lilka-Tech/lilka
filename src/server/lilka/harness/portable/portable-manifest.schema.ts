import { z } from 'zod';

const DigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const ResourceKindSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const ResourceIdSchema = z.string().min(1).max(200);
const RelativePathSchema = z
  .string()
  .min(1)
  .refine((path) => !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..'), 'path must be portable-root relative');

export const PortableResourceIndexEntrySchema = z
  .object({
    kind: ResourceKindSchema,
    id: ResourceIdSchema,
    path: RelativePathSchema,
    digest: DigestSchema,
    generation: z.number().int().positive(),
    dbRevision: z.string().min(1).nullable(),
    extensions: z.record(z.string().regex(/^[a-z][a-z0-9-]*:/), z.unknown()).default({}),
  })
  .strict();

export const PortableTombstoneSchema = z
  .object({
    kind: ResourceKindSchema,
    id: ResourceIdSchema,
    generation: z.number().int().positive(),
    lastDigest: DigestSchema,
    deletedAt: z.iso.datetime(),
  })
  .strict();

export const PortableManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    project: z.object({ id: z.string().min(1), name: z.string().min(1).optional() }).strict(),
    resources: z.array(PortableResourceIndexEntrySchema).default([]),
    aliases: z.record(z.string(), z.string()).default({}),
    migration: z
      .object({
        source: z.enum(['embedded', 'dedicated']).nullable(),
        sourceVersion: z.number().int().positive().nullable(),
        migratedAt: z.iso.datetime().nullable(),
        backupPath: z.string().nullable(),
        incomplete: z.boolean().default(false),
      })
      .strict(),
    checkpoint: z.object({ reconciledAt: z.iso.datetime().nullable(), revision: z.number().int().nonnegative() }).strict(),
    tombstones: z.array(PortableTombstoneSchema).default([]),
    extensions: z.record(z.string().regex(/^[a-z][a-z0-9-]*:/), z.unknown()).default({}),
  })
  .strict()
  .superRefine((manifest, context) => {
    const identities = new Set<string>();
    const paths = new Set<string>();
    for (const resource of manifest.resources) {
      const identity = `${resource.kind}:${resource.id}`;
      if (identities.has(identity)) context.addIssue({ code: 'custom', message: `duplicate resource identity: ${identity}` });
      identities.add(identity);
      if (paths.has(resource.path.toLowerCase())) context.addIssue({ code: 'custom', message: `duplicate resource path: ${resource.path}` });
      paths.add(resource.path.toLowerCase());
      const tombstone = manifest.tombstones.find((item) => item.kind === resource.kind && item.id === resource.id);
      if (tombstone && tombstone.generation >= resource.generation)
        context.addIssue({ code: 'custom', message: `stale active generation for deleted resource: ${identity}` });
    }
  });

export type PortableManifest = z.infer<typeof PortableManifestSchema>;
export type PortableResourceIndexEntry = z.infer<typeof PortableResourceIndexEntrySchema>;
export type PortableTombstone = z.infer<typeof PortableTombstoneSchema>;

export function mergePortableTombstones(left: PortableTombstone[], right: PortableTombstone[]): PortableTombstone[] {
  const merged = new Map<string, PortableTombstone>();
  for (const item of [...left, ...right]) {
    const key = `${item.kind}:${item.id}`;
    const previous = merged.get(key);
    if (!previous || item.generation > previous.generation || (item.generation === previous.generation && item.deletedAt > previous.deletedAt))
      merged.set(key, item);
  }
  return [...merged.values()].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
}

export function deletePortableResource(
  manifest: PortableManifest,
  identity: { kind: string; id: string },
  deletedAt = new Date().toISOString(),
): PortableManifest {
  const resource = manifest.resources.find((item) => item.kind === identity.kind && item.id === identity.id);
  if (!resource) return manifest;
  return PortableManifestSchema.parse({
    ...manifest,
    resources: manifest.resources.filter((item) => item !== resource),
    tombstones: mergePortableTombstones(manifest.tombstones, [
      { kind: resource.kind, id: resource.id, generation: resource.generation + 1, lastDigest: resource.digest, deletedAt },
    ]),
  });
}

export function restorePortableResource(manifest: PortableManifest, resource: Omit<PortableResourceIndexEntry, 'generation'>): PortableManifest {
  const tombstone = manifest.tombstones.find((item) => item.kind === resource.kind && item.id === resource.id);
  if (!tombstone) throw new Error(`No tombstone exists for ${resource.kind}:${resource.id}`);
  return PortableManifestSchema.parse({
    ...manifest,
    resources: [...manifest.resources, { ...resource, generation: tombstone.generation + 1 }],
    tombstones: manifest.tombstones.filter((item) => item !== tombstone),
  });
}

export function vacuumPortableTombstones(manifest: PortableManifest, identities: Array<{ kind: string; id: string }>): PortableManifest {
  const selected = new Set(identities.map((item) => `${item.kind}:${item.id}`));
  return PortableManifestSchema.parse({ ...manifest, tombstones: manifest.tombstones.filter((item) => !selected.has(`${item.kind}:${item.id}`)) });
}
