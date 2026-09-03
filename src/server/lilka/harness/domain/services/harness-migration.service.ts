import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  HARNESS_MANIFEST_VERSION,
  type HarnessEventType,
  type HarnessManifestV2,
  type HarnessResourceType,
  type WorkspaceManifestV1,
} from '@/server/shared/schemas/harness-git.schema';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { HarnessEventJournal } from './harness-event-journal.service';
import { HarnessFilesystemStore } from './harness-filesystem.store';

const RESOURCE_LAYOUT: Array<{ type: HarnessResourceType; directory: string; values: (snapshot: ProjectSnapshot) => Array<Record<string, unknown>> }> = [
  { type: 'provider', directory: 'providers', values: (snapshot) => snapshot.harness.providers },
  { type: 'model', directory: 'models', values: (snapshot) => snapshot.harness.models },
  { type: 'agent', directory: 'agents', values: (snapshot) => snapshot.harness.agents },
  { type: 'agency', directory: 'agencies', values: (snapshot) => snapshot.harness.agencies },
  { type: 'skill', directory: 'skills', values: (snapshot) => snapshot.harness.skills },
  { type: 'command', directory: 'commands', values: (snapshot) => snapshot.harness.commands },
  { type: 'mcp', directory: 'mcps', values: (snapshot) => snapshot.harness.mcps },
  { type: 'plugin', directory: 'plugins', values: (snapshot) => snapshot.harness.plugins },
  { type: 'tool', directory: 'tools', values: (snapshot) => snapshot.harness.tools },
  { type: 'tool-pack', directory: 'tool-packs', values: (snapshot) => snapshot.harness.toolPacks },
  { type: 'trigger', directory: 'triggers', values: (snapshot) => snapshot.triggers },
  {
    type: 'memory',
    directory: 'memories',
    values: (snapshot) => [
      ...(snapshot.memories.profile ? [{ ref: 'memory-profile:project', kind: 'profile', ...snapshot.memories.profile }] : []),
      ...snapshot.memories.entries.map((entry) => ({ kind: 'entry', ...entry })),
    ],
  },
  { type: 'recording', directory: 'recordings', values: (snapshot) => snapshot.recordings },
];

@Injectable()
export class HarnessMigrationService {
  constructor(
    private readonly filesystem: HarnessFilesystemStore,
    private readonly journal: HarnessEventJournal,
  ) {}

  async migrateV4(harnessRoot: string, rawSnapshot: unknown, originId?: string | null): Promise<{ manifest: HarnessManifestV2; events: number }> {
    const snapshot = ProjectSnapshotSchema.parse(rawSnapshot);
    const projectId = this.slug(snapshot.meta.name);
    const resources: HarnessManifestV2['resources'] = {};
    const manifest: HarnessManifestV2 = {
      schemaVersion: HARNESS_MANIFEST_VERSION,
      project: { id: projectId, originId: originId ?? null, name: snapshot.meta.name, description: snapshot.meta.description ?? null },
      resources,
      trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
    };
    const workspace: WorkspaceManifestV1 = {
      schemaVersion: 1,
      repositories: snapshot.meta.gitOrigins.map((origin, index) => ({
        id: this.slug(origin.name || `repository-${index + 1}`),
        role: 'code',
        path: origin.repositoryRelativePath || this.slug(origin.name || `repository-${index + 1}`),
        remotes: [{ name: 'origin', url: origin.remoteUrl }],
        defaultBranch: origin.defaultBranch ?? null,
      })),
    };
    await this.filesystem.initialize(harnessRoot, manifest, workspace);

    for (const layout of RESOURCE_LAYOUT) {
      const references: Array<{ id: string; path: string }> = [];
      const used = new Set<string>();
      for (const [index, value] of layout.values(snapshot).entries()) {
        const rawId = String(value.name ?? value.title ?? value.ref ?? `${layout.type}-${index + 1}`);
        let id = this.slug(rawId);
        while (used.has(id)) id = `${id}-${index + 1}`;
        used.add(id);
        const path = layout.type === 'tool' ? `resources/${layout.directory}/${id}/tool.yaml` : `resources/${layout.directory}/${id}.yaml`;
        await this.filesystem.writeResource(harnessRoot, path, value);
        if (layout.type === 'tool') {
          const artifact = (value as { artifact?: { executor?: { type?: string; files?: Record<string, string> } } }).artifact;
          if (artifact?.executor?.type === 'script') {
            for (const [sourcePath, source] of Object.entries(artifact.executor.files ?? {})) {
              if (!/\.(?:ts|tsx|py)$/i.test(sourcePath)) throw new Error(`Unsupported custom tool source file: ${sourcePath}`);
              if (Buffer.byteLength(source, 'utf8') > 1024 * 1024) throw new Error(`Custom tool source exceeds 1 MiB: ${sourcePath}`);
              await this.filesystem.writeSource(harnessRoot, `resources/${layout.directory}/${id}/src/${sourcePath}`, source);
            }
          }
        }
        references.push({ id, path });
      }
      if (references.length) resources[layout.type] = references;
    }
    await this.filesystem.writeManifest(harnessRoot, manifest);

    let eventCount = 0;
    eventCount += await this.appendEvents(harnessRoot, projectId, 'conversation', snapshot.conversations.items);
    eventCount += await this.appendEvents(harnessRoot, projectId, 'task', snapshot.tasks.items);
    eventCount += await this.appendEvents(harnessRoot, projectId, 'trace', snapshot.tasks.traces);
    eventCount += await this.appendEvents(harnessRoot, projectId, 'improvement', snapshot.improvements);
    return { manifest, events: eventCount };
  }

  private async appendEvents(harnessRoot: string, projectRef: string, type: HarnessEventType, values: Array<Record<string, unknown>>): Promise<number> {
    for (const value of values) {
      const entityRef = String(value.ref ?? `${type}:${JSON.stringify(value).slice(0, 64)}`);
      const occurredAt = this.date(value.updatedAt ?? value.createdAt);
      await this.journal.append(harnessRoot, {
        schemaVersion: 1,
        id: this.deterministicUuid(`${projectRef}:${type}:${entityRef}:${occurredAt}:${this.digest(value)}`),
        type,
        projectRef,
        entityRef,
        occurredAt,
        checkpoint: this.checkpoint(value.status),
        payload: value,
      });
    }
    return values.length;
  }

  private checkpoint(status: unknown): 'completed' | 'failed' | 'cancelled' | 'manual' {
    const normalized = String(status ?? '').toLowerCase();
    if (normalized === 'completed' || normalized === 'failed' || normalized === 'cancelled') return normalized;
    return 'manual';
  }

  private date(value: unknown): string {
    const parsed = value ? new Date(String(value)) : new Date(0);
    return Number.isNaN(parsed.valueOf()) ? new Date(0).toISOString() : parsed.toISOString();
  }

  private slug(value: string): string {
    const slug = value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'resource';
  }

  private deterministicUuid(value: string): string {
    const hash = createHash('sha256').update(value).digest('hex').slice(0, 32).split('');
    hash[12] = '5';
    hash[16] = ['8', '9', 'a', 'b'][Number.parseInt(hash[16] ?? '0', 16) % 4] ?? '8';
    const compact = hash.join('');
    return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
  }

  private digest(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
  }
}
