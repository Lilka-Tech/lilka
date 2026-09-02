import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import {
  type HarnessEventV1,
  HarnessEventV1Schema,
  type HarnessReconciliationResult,
  type HarnessResourceType,
} from '@/server/shared/schemas/harness-git.schema';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { HarnessProjectionStateEntity } from '../entities/harness-projection-state.entity';
import { HarnessTrustDecisionEntity } from '../entities/harness-trust-decision.entity';
import { HarnessFilesystemStore } from './harness-filesystem.store';
import { HarnessTrustPolicy } from './harness-trust-policy.service';

const DIRECTORY_TO_TYPE: Record<string, HarnessResourceType> = {
  providers: 'provider',
  models: 'model',
  agents: 'agent',
  agencies: 'agency',
  skills: 'skill',
  commands: 'command',
  mcps: 'mcp',
  plugins: 'plugin',
  tools: 'tool',
  'tool-packs': 'tool-pack',
  triggers: 'trigger',
  memories: 'memory',
  recordings: 'recording',
};
type Document = {
  path: string;
  type: HarnessResourceType;
  value: Record<string, unknown>;
  digest: string;
  approved: boolean;
};

@Injectable()
export class HarnessReconciliationService {
  constructor(
    private readonly filesystem: HarnessFilesystemStore,
    private readonly trust: HarnessTrustPolicy,
    private readonly snapshots: BuildProjectSnapshotUseCase,
    private readonly applySnapshot: ApplyProjectSnapshotUseCase,
    private readonly dataSource: DataSource,
    @InjectRepository(HarnessTrustDecisionEntity) private readonly decisions: Repository<HarnessTrustDecisionEntity>,
    @InjectRepository(HarnessProjectionStateEntity) private readonly states: Repository<HarnessProjectionStateEntity>,
  ) {}

  async inspect(harnessRoot: string, projectId?: string): Promise<HarnessReconciliationResult> {
    return (await this.analyze(harnessRoot, projectId)).result;
  }

  async decide(
    projectId: string,
    harnessRoot: string,
    input: {
      path: string;
      digest: string;
      decision: 'trusted' | 'rejected';
      reason?: string;
      userId?: string;
    },
  ): Promise<void> {
    const document = (await this.analyze(harnessRoot, projectId)).documents.find((item) => item.path === input.path && item.digest === input.digest);
    if (!document) throw new ConflictException('The reviewed resource changed; refresh the diff before deciding');
    await this.decisions.upsert(
      {
        id: randomUUID(),
        projectId,
        resourcePath: input.path,
        resourceType: document.type,
        digest: input.digest,
        decision: input.decision,
        reason: input.reason ?? null,
        userId: input.userId ?? null,
      },
      ['projectId', 'resourcePath', 'digest'],
    );
  }

  async apply(projectId: string, harnessRoot: string): Promise<HarnessReconciliationResult> {
    const analysis = await this.analyze(harnessRoot, projectId);
    if (analysis.result.conflicts.length || analysis.result.rejected.length) return analysis.result;
    const approved = analysis.documents.filter((item) => item.approved);
    if (!approved.length) return analysis.result;
    const snapshot = await this.snapshots.execute(projectId);
    this.projectDocuments(snapshot, approved);
    await this.projectEvents(harnessRoot, snapshot);
    try {
      await this.applySnapshot.execute(projectId, snapshot, {
        reviewedHarness: true,
      });
      await this.persistStates(projectId, approved, 'applied', null);
    } catch (error) {
      await this.persistStates(projectId, approved, 'error', error instanceof Error ? error.message : String(error));
      throw error;
    }
    return this.inspect(harnessRoot, projectId);
  }

  private async persistStates(projectId: string, documents: Document[], status: 'applied' | 'error', error: string | null): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      for (const item of documents)
        await manager.getRepository(HarnessProjectionStateEntity).upsert(
          {
            id: randomUUID(),
            projectId,
            resourcePath: item.path,
            resourceType: item.type,
            appliedDigest: status === 'applied' ? item.digest : null,
            status,
            lastError: error,
          },
          ['projectId', 'resourcePath'],
        );
    });
  }

  private async analyze(harnessRoot: string, projectId?: string): Promise<{ result: HarnessReconciliationResult; documents: Document[] }> {
    const manifest = await this.filesystem.readManifest(harnessRoot);
    const files = await this.filesystem.listResourceFiles(harnessRoot);
    const declared = new Set(
      Object.values(manifest.resources)
        .flat()
        .map((entry) => entry.path),
    );
    const states = projectId ? await this.states.findBy({ projectId }) : [];
    const stateByPath = new Map(states.map((state) => [state.resourcePath, state]));
    const decisions = projectId ? await this.decisions.findBy({ projectId }) : [];
    const decisionByKey = new Map(decisions.map((item) => [`${item.resourcePath}:${item.digest}`, item.decision]));
    const result: HarnessReconciliationResult = {
      created: [],
      updated: [],
      archived: [],
      conflicts: [],
      pendingReview: [],
      rejected: [],
    };
    const documents: Document[] = [];
    const lowerPaths = new Set<string>();
    for (const path of files) {
      if (lowerPaths.has(path.toLowerCase())) {
        result.rejected.push({
          path,
          reason: 'case-insensitive path collision',
        });
        continue;
      }
      lowerPaths.add(path.toLowerCase());
      try {
        const type = DIRECTORY_TO_TYPE[path.split('/')[1] ?? ''];
        if (!type) {
          result.rejected.push({ path, reason: 'unknown resource directory' });
          continue;
        }
        const value = (await this.filesystem.readResource(harnessRoot, path)) as Record<string, unknown>;
        const digest = createHash('sha256').update(this.canonical(value)).digest('hex');
        const policy = this.trust.evaluate(type, value);
        const decision = decisionByKey.get(`${path}:${digest}`);
        if (!declared.has(path))
          result.conflicts.push({
            path,
            message: 'resource file is not declared in manifest.yaml',
          });
        else if (decision === 'rejected')
          result.rejected.push({
            path,
            reason: 'rejected by local trust decision',
          });
        else if (policy.decision === 'review-required' && decision !== 'trusted')
          result.pendingReview.push({
            path,
            reason: `${policy.reason ?? 'review required'} [sha256:${digest}]`,
          });
        else (stateByPath.get(path)?.appliedDigest ? result.updated : result.created).push(path);
        documents.push({
          path,
          type,
          value,
          digest,
          approved: declared.has(path) && decision !== 'rejected' && (policy.decision === 'trusted' || decision === 'trusted'),
        });
      } catch (error) {
        result.rejected.push({
          path,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const existing = new Set(files);
    for (const path of declared)
      if (!existing.has(path))
        result.conflicts.push({
          path,
          message: 'declared resource file is missing',
        });
    for (const state of states) if (!declared.has(state.resourcePath)) result.archived.push(state.resourcePath);
    const toolSourceFiles = await this.filesystem.listToolSourceFiles(harnessRoot);
    const toolSourceSet = new Set(toolSourceFiles);
    const toolSourceBytes = new Map<string, number>();
    for (const sourcePath of toolSourceFiles) {
      const match = sourcePath.match(/^resources\/tools\/([^/]+)\/src\/(.+)$/);
      const definitionPath = match ? `resources/tools/${match[1]}/tool.yaml` : '';
      const document = documents.find((item) => item.path === definitionPath);
      const artifact = document?.value.artifact as { executor?: { type?: string; files?: Record<string, string> } } | undefined;
      const expected = match && artifact?.executor?.type === 'script' ? artifact.executor.files?.[match[2]] : undefined;
      const actual = await this.filesystem.readText(harnessRoot, sourcePath);
      const packageId = match?.[1] ?? 'unknown';
      toolSourceBytes.set(packageId, (toolSourceBytes.get(packageId) ?? 0) + Buffer.byteLength(actual, 'utf8'));
      if (expected === undefined)
        result.rejected.push({
          path: sourcePath,
          reason: 'tool source is not declared by its immutable artifact',
        });
      else if (Buffer.byteLength(actual, 'utf8') > 1024 * 1024)
        result.rejected.push({
          path: sourcePath,
          reason: 'tool source exceeds 1 MiB',
        });
      else if (actual.includes('\0'))
        result.rejected.push({
          path: sourcePath,
          reason: 'binary tool source is forbidden',
        });
      else if (actual !== expected)
        result.conflicts.push({
          path: sourcePath,
          message: 'tool source diverges from tool.yaml; create a new revision',
        });
    }
    for (const [packageId, bytes] of toolSourceBytes)
      if (bytes > 8 * 1024 * 1024)
        result.rejected.push({
          path: `resources/tools/${packageId}/src`,
          reason: 'tool source package exceeds 8 MiB',
        });
    for (const document of documents.filter((item) => item.type === 'tool')) {
      const artifact = document.value.artifact as { executor?: { type?: string; files?: Record<string, string> } } | undefined;
      if (artifact?.executor?.type !== 'script') continue;
      const directory = document.path.slice(0, -'tool.yaml'.length);
      for (const sourcePath of Object.keys(artifact.executor.files ?? {})) {
        const expectedPath = `${directory}src/${sourcePath}`;
        if (!toolSourceSet.has(expectedPath))
          result.conflicts.push({
            path: expectedPath,
            message: 'declared tool source file is missing',
          });
      }
    }
    return { result, documents };
  }

  private projectDocuments(snapshot: ProjectSnapshot, documents: Document[]): void {
    const grouped = new Map<HarnessResourceType, Record<string, unknown>[]>();
    for (const item of documents) grouped.set(item.type, [...(grouped.get(item.type) ?? []), item.value]);
    if (grouped.has('provider')) snapshot.harness.providers = grouped.get('provider') as ProjectSnapshot['harness']['providers'];
    if (grouped.has('model')) snapshot.harness.models = grouped.get('model') as ProjectSnapshot['harness']['models'];
    if (grouped.has('agent')) snapshot.harness.agents = grouped.get('agent') as ProjectSnapshot['harness']['agents'];
    if (grouped.has('agency')) snapshot.harness.agencies = grouped.get('agency') as ProjectSnapshot['harness']['agencies'];
    if (grouped.has('skill')) snapshot.harness.skills = grouped.get('skill') as ProjectSnapshot['harness']['skills'];
    if (grouped.has('command')) snapshot.harness.commands = grouped.get('command') as ProjectSnapshot['harness']['commands'];
    if (grouped.has('mcp')) snapshot.harness.mcps = grouped.get('mcp') as ProjectSnapshot['harness']['mcps'];
    if (grouped.has('plugin')) snapshot.harness.plugins = grouped.get('plugin') as ProjectSnapshot['harness']['plugins'];
    if (grouped.has('tool')) snapshot.harness.tools = grouped.get('tool') as ProjectSnapshot['harness']['tools'];
    if (grouped.has('tool-pack')) snapshot.harness.toolPacks = grouped.get('tool-pack') as ProjectSnapshot['harness']['toolPacks'];
    if (grouped.has('trigger')) snapshot.triggers = grouped.get('trigger') as ProjectSnapshot['triggers'];
    if (grouped.has('memory')) {
      const memories = grouped.get('memory') ?? [];
      const profile = memories.find((value) => value.kind === 'profile');
      snapshot.memories.profile = profile
        ? ({
            content: profile.content,
            active: profile.active,
            version: profile.version,
            source: profile.source,
            updatedAt: profile.updatedAt,
          } as ProjectSnapshot['memories']['profile'])
        : snapshot.memories.profile;
      snapshot.memories.entries = memories.filter((value) => value.kind !== 'profile') as ProjectSnapshot['memories']['entries'];
    }
    if (grouped.has('recording')) snapshot.recordings = grouped.get('recording') as ProjectSnapshot['recordings'];
  }

  private async projectEvents(harnessRoot: string, snapshot: ProjectSnapshot): Promise<void> {
    const events: HarnessEventV1[] = [];
    for (const path of await this.filesystem.listEventFiles(harnessRoot)) {
      const event = HarnessEventV1Schema.parse(JSON.parse(await this.filesystem.readText(harnessRoot, path)));
      events.push(event);
    }
    events.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
    const upsert = <T extends { ref: string }>(items: T[], value: T) => {
      const index = items.findIndex((item) => item.ref === value.ref);
      if (index >= 0) items[index] = value;
      else items.push(value);
    };
    for (const event of events) {
      if (event.type === 'conversation') {
        const patch = event.payload.patch as
          | {
              updatedAt?: string;
              messages?: ProjectSnapshot['conversations']['items'][number]['messages'];
            }
          | undefined;
        const ref = String(event.payload.ref ?? event.entityRef);
        if (patch) {
          const conversation = snapshot.conversations.items.find((item) => item.ref === ref);
          if (!conversation) continue;
          const messages = new Map(conversation.messages.map((message) => [message.ref, message]));
          for (const message of patch.messages ?? []) messages.set(message.ref, message);
          conversation.messages = [...messages.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          conversation.updatedAt = patch.updatedAt ?? conversation.updatedAt;
        } else {
          upsert(snapshot.conversations.items, event.payload as ProjectSnapshot['conversations']['items'][number]);
        }
      } else if (event.type === 'task') upsert(snapshot.tasks.items, event.payload as ProjectSnapshot['tasks']['items'][number]);
      else if (event.type === 'trace') upsert(snapshot.tasks.traces, event.payload as ProjectSnapshot['tasks']['traces'][number]);
      else if (event.type === 'improvement') upsert(snapshot.improvements, event.payload as ProjectSnapshot['improvements'][number]);
    }
  }

  private canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((item) => this.canonical(item)).join(',')}]`;
    if (value && typeof value === 'object')
      return `{${Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => `${JSON.stringify(key)}:${this.canonical(item)}`)
        .join(',')}}`;
    return JSON.stringify(value);
  }
}
