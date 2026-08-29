import { describe, expect, it } from 'bun:test';
import {
  HARNESS_MANIFEST_VERSION,
  HarnessEventV1Schema,
  HarnessManifestV1Schema,
  WorkspaceManifestV1Schema,
} from '@/server/shared/schemas/harness-git.schema';

describe('Git-native harness schemas', () => {
  it('accepts a portable V1 manifest', () => {
    expect(
      HarnessManifestV1Schema.parse({
        schemaVersion: HARNESS_MANIFEST_VERSION,
        project: { id: 'checkout-api', name: 'Checkout API' },
        resources: { agent: [{ id: 'backend-engineer', path: 'resources/agents/backend-engineer.yaml' }] },
      }).project.id,
    ).toBe('checkout-api');
  });

  it.each(['/tmp/backend', '../backend', 'C:\\backend'])('rejects unsafe workspace path %s', (path) => {
    expect(
      WorkspaceManifestV1Schema.safeParse({
        schemaVersion: HARNESS_MANIFEST_VERSION,
        repositories: [{ id: 'backend', role: 'code', path, remotes: [] }],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate member identities and paths', () => {
    const parsed = WorkspaceManifestV1Schema.safeParse({
      schemaVersion: HARNESS_MANIFEST_VERSION,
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
        schemaVersion: HARNESS_MANIFEST_VERSION,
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
