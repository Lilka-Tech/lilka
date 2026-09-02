import { describe, expect, it } from 'bun:test';
import {
  HARNESS_DOCUMENT_VERSION,
  HARNESS_MANIFEST_VERSION,
  HarnessEventV1Schema,
  HarnessManifestSchema,
  HarnessManifestV1Schema,
  WorkspaceManifestV1Schema,
} from '@/server/shared/schemas/harness-git.schema';

describe('Git-native harness schemas', () => {
  it('accepts a portable V1 manifest', () => {
    expect(
      HarnessManifestV1Schema.parse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        project: { id: 'checkout-api', name: 'Checkout API' },
        resources: { agent: [{ id: 'backend-engineer', path: 'resources/agents/backend-engineer.yaml' }] },
      }).project.id,
    ).toBe('checkout-api');
  });

  it('migrates a V1 manifest to V2 without changing resources', () => {
    const parsed = HarnessManifestSchema.parse({
      schemaVersion: 1,
      project: { id: 'checkout-api', name: 'Checkout API' },
      resources: { plugin: [{ id: 'native', path: 'resources/plugins/native.yaml' }] },
    });
    expect(parsed.schemaVersion).toBe(HARNESS_MANIFEST_VERSION);
    expect(parsed.resources.plugin?.[0]?.id).toBe('native');
  });

  it('accepts an optional originId provenance marker and defaults to absent', () => {
    const withOrigin = HarnessManifestV1Schema.parse({
      schemaVersion: HARNESS_DOCUMENT_VERSION,
      project: { id: 'checkout-api', originId: '11111111-1111-4111-8111-111111111111', name: 'Checkout API' },
      resources: {},
    });
    expect(withOrigin.project.originId).toBe('11111111-1111-4111-8111-111111111111');

    const withoutOrigin = HarnessManifestV1Schema.parse({
      schemaVersion: HARNESS_DOCUMENT_VERSION,
      project: { id: 'checkout-api', name: 'Checkout API' },
      resources: {},
    });
    expect(withoutOrigin.project.originId).toBeUndefined();
  });

  it.each(['/tmp/backend', '../backend', 'C:\\backend'])('rejects unsafe workspace path %s', (path) => {
    expect(
      WorkspaceManifestV1Schema.safeParse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        repositories: [{ id: 'backend', role: 'code', path, remotes: [] }],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate member identities and paths', () => {
    const parsed = WorkspaceManifestV1Schema.safeParse({
      schemaVersion: HARNESS_DOCUMENT_VERSION,
      repositories: [
        { id: 'backend', role: 'code', path: 'backend', remotes: [] },
        { id: 'backend', role: 'code', path: 'backend-copy', remotes: [] },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('requires terminal or manual checkpoints for append-only events', () => {
    expect(
      HarnessEventV1Schema.safeParse({
        schemaVersion: HARNESS_DOCUMENT_VERSION,
        id: crypto.randomUUID(),
        type: 'task',
        projectRef: 'checkout',
        entityRef: 'task:one',
        occurredAt: new Date().toISOString(),
        checkpoint: 'running',
        payload: {},
      }).success,
    ).toBe(false);
  });
});
