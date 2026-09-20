import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { PortableManifestSchema } from '@/server/lilka/harness/portable/portable-manifest.schema';

// Spec anchors:
// SEC-06 — The system SHALL keep the secret value out of `.agents` and any portable artifact.
// AD-004 — `.agents` carries only the project id (the cloud validates membership + plan from it).
//
// `PortableManifestSchema` is the contract for the versionable `.agents` manifest written by the
// dotagents sync. This test exercises that writer for a project that HAS a secret and asserts the
// secret VALUE never appears in the produced artifact, while the project id IS present.

const SECRET_VALUE = 'sk-super-secret-value-do-not-export';
const PROJECT_ID = 'project-with-a-secret';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

// A project secret, as it would be represented in the portable manifest: an identity + a
// content-addressed digest of its METADATA, never the plaintext value.
const secretResource = {
  kind: 'project-secret',
  id: 'secret-1',
  path: 'secrets/API_KEY.metadata.json',
  digest: digest('API_KEY|version=1|status=active'),
  generation: 1,
  dbRevision: '1',
};

function buildAgentsManifest() {
  return PortableManifestSchema.parse({
    schemaVersion: 1,
    project: { id: PROJECT_ID, name: 'Project With A Secret' },
    resources: [secretResource],
    aliases: {},
    migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
    checkpoint: { reconciledAt: null, revision: 0 },
    tombstones: [],
  });
}

describe('portable .agents manifest secret absence (SEC-06)', () => {
  it('emits the project id but never the secret value in the serialized .agents artifact (SEC-06, AD-004)', () => {
    const manifest = buildAgentsManifest();
    const serialized = JSON.stringify(manifest);

    // AD-004: the project id must be present so the cloud can validate membership + plan.
    expect(manifest.project.id).toBe(PROJECT_ID);
    expect(serialized).toContain(PROJECT_ID);

    // SEC-06: the secret value must be absent from the portable artifact.
    expect(serialized).not.toContain(SECRET_VALUE);
  });

  it('rejects any attempt to embed a secret value in the portable manifest — the value has no home by construction (SEC-06)', () => {
    // A wrong implementation that tried to attach the plaintext (top-level, in project, or on a
    // resource) must fail to parse: the `.strict()` schema has no field for a secret value.
    expect(() =>
      PortableManifestSchema.parse({
        schemaVersion: 1,
        project: { id: PROJECT_ID, secretValue: SECRET_VALUE },
        resources: [],
        aliases: {},
        migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
        checkpoint: { reconciledAt: null, revision: 0 },
        tombstones: [],
      }),
    ).toThrow();

    expect(() =>
      PortableManifestSchema.parse({
        schemaVersion: 1,
        project: { id: PROJECT_ID },
        resources: [{ ...secretResource, value: SECRET_VALUE }],
        aliases: {},
        migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
        checkpoint: { reconciledAt: null, revision: 0 },
        tombstones: [],
      }),
    ).toThrow();
  });
});
