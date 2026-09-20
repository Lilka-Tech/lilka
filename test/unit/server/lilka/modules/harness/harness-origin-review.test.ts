import { expect, it } from 'bun:test';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { HarnessTrustPolicy } from '@/server/lilka/harness/domain/services/harness-trust-policy.service';
import { HARNESS_MANIFEST_VERSION } from '@/server/shared/schemas/harness-git.schema';

it('binds explicit origin consent to the reviewed project, root and manifest while executable resources inherit project consent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-origin-review-'));
  const security = new HarnessSecurityService();
  const filesystem = new HarnessFilesystemStore(new HarnessManifestParser(security), security);
  const rows: any[] = [];
  const find = (where: Record<string, unknown>) => rows.find((row) => Object.entries(where).every(([key, value]) => row[key] === value));
  const decisions = {
    findOneBy: async (where: Record<string, unknown>) => find(where),
    findBy: async () => {
      throw new Error('Legacy resource decisions must not gate sharing');
    },
    upsert: async (row: any) => {
      const existing = find({ projectId: row.projectId, resourcePath: row.resourcePath, digest: row.digest });
      if (existing) Object.assign(existing, row);
      else rows.push(row);
    },
  };
  const service = new HarnessReconciliationService(
    filesystem,
    new HarnessTrustPolicy(),
    {} as never,
    {} as never,
    {} as never,
    decisions as never,
    { findBy: async () => [] } as never,
  );
  try {
    const harness = join(root, 'original');
    const manifest = {
      schemaVersion: HARNESS_MANIFEST_VERSION,
      project: { id: 'source', name: 'Source', originId: 'source-project' },
      resources: { command: [{ id: 'command', path: 'resources/commands/command.yaml' }] },
      trust: { executableChanges: 'review-required' as const, externalLinks: 'review-required' as const },
    };
    await filesystem.initialize(harness, manifest, { schemaVersion: 1, repositories: [] });
    await filesystem.writeResource(harness, 'resources/commands/command.yaml', {
      ref: 'command:one',
      name: 'Command',
      description: 'Review separately',
      inputTemplate: '{{input}}',
    });
    const review = await service.reviewOrigin(harness, 'destination');
    expect(review.trusted).toBe(false);
    const input = { path: 'manifest.yaml', digest: review.digest, decision: 'trusted' as const, reason: 'Explicit origin review' };
    await service.decide('destination', harness, input);
    const decisionId = rows[0].id;
    await service.decide('destination', harness, input);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(decisionId);
    expect((await service.reviewOrigin(harness, 'destination')).trusted).toBe(true);
    expect((await service.reviewOrigin(harness, 'other-project')).trusted).toBe(false);
    expect((await service.inspect(harness, 'destination')).pendingReview).toEqual([]);
    expect((await service.inspect(harness, 'destination')).created).toContain('resources/commands/command.yaml');
    const copied = join(root, 'copied');
    await cp(harness, copied, { recursive: true });
    expect((await service.reviewOrigin(copied, 'destination')).trusted).toBe(false);
    await filesystem.writeManifest(harness, { ...manifest, project: { ...manifest.project, originId: 'changed-origin' } });
    expect((await service.reviewOrigin(harness, 'destination')).trusted).toBe(false);
    await expect(service.decide('destination', harness, input)).rejects.toThrow('origem mudou');
    expect(rows).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
