import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { z } from 'zod';
import { HarnessProjectionStateEntity } from '@/server/lilka/harness/domain/entities/harness-projection-state.entity';
import { HarnessTrustDecisionEntity } from '@/server/lilka/harness/domain/entities/harness-trust-decision.entity';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { canonicalHarnessValue, harnessOriginReviewDigest } from '@/server/lilka/harness/domain/services/harness-origin-review-digest';
import { HarnessTrustPolicy } from '@/server/lilka/harness/domain/services/harness-trust-policy.service';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import {
  type HarnessEventV1,
  HarnessEventV1Schema,
  type HarnessReconciliationResult,
  type HarnessResourceType,
} from '@/server/shared/schemas/harness-git.schema';
import {
  AcpProviderRequirementSchema,
  DecisionModelRequirementSchema,
  type ProjectSnapshot,
  snapshotExecutionBackendRef,
} from '@/server/shared/schemas/project-snapshot.schema';

const DIRECTORY_TO_TYPE: Record<string, HarnessResourceType> = {
  'acp-providers': 'acp-provider',
  'decision-models': 'decision-model',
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
  behaviors: 'behavior',
  triggers: 'trigger',
  memories: 'memory',
  recordings: 'recording',
  workspaces: 'workspace',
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
    const analysis = await this.analyze(harnessRoot, projectId);
    if (!projectId) return analysis.result;
    const requirements = new Map<string, { ref: string; name: string; registryId?: string }>();
    for (const document of analysis.documents.filter((item) => item.type === 'acp-provider')) {
      const parsed = AcpProviderRequirementSchema.safeParse(document.value);
      if (parsed.success) requirements.set(parsed.data.ref, parsed.data);
    }
    for (const document of analysis.documents.filter((item) => item.type === 'agent')) {
      const sequence = document.value.executionSequence;
      if (!Array.isArray(sequence)) continue;
      for (const entry of sequence)
        if (entry?.type === 'acp' && typeof entry.id === 'string') {
          const ref = snapshotExecutionBackendRef(entry);
          // Carry the real registry identity (e.g. "opencode") so it resolves against
          // existing account bindings. When absent, the binding falls back to the mapped
          // local provider id.
          if (!requirements.has(ref))
            requirements.set(ref, {
              ref,
              name: `ACP — ${String(document.value.name ?? 'agente importado')}`,
              ...(typeof entry.registryId === 'string' ? { registryId: entry.registryId } : {}),
            });
        }
    }
    const decisionRequirements = analysis.documents
      .filter((item) => item.type === 'decision-model')
      .flatMap((item) => {
        const parsed = DecisionModelRequirementSchema.safeParse(item.value);
        return parsed.success ? [parsed.data] : [];
      });
    return {
      ...analysis.result,
      ...(requirements.size ? { acpBindings: await this.applySnapshot.describeAcpBindings(projectId, [...requirements.values()]) } : {}),
      ...(decisionRequirements.length ? { decisionBindings: await this.applySnapshot.describeDecisionBindings(projectId, decisionRequirements) } : {}),
    };
  }

  async reviewOrigin(harnessRoot: string, projectId: string) {
    const manifest = await this.filesystem.readManifest(harnessRoot);
    const digest = harnessOriginReviewDigest(this.filesystem.root(harnessRoot), manifest);
    const decision = await this.decisions.findOneBy({ projectId, resourcePath: 'manifest.yaml', resourceType: 'origin', digest });
    return { originId: manifest.project.originId ?? null, name: manifest.project.name, digest, trusted: decision?.decision === 'trusted' };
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
    if (input.path === 'manifest.yaml') {
      const review = await this.reviewOrigin(harnessRoot, projectId);
      if (!review.originId || review.originId === projectId || review.digest !== input.digest) {
        throw new ConflictException('A origem mudou; atualize a revisão antes de confirmar.');
      }
      const key = { projectId, resourcePath: input.path, digest: input.digest };
      const existing = await this.decisions.findOneBy(key);
      await this.decisions.upsert(
        {
          ...key,
          id: existing?.id ?? randomUUID(),
          resourceType: 'origin',
          decision: input.decision,
          reason: input.reason ?? null,
          userId: input.userId ?? null,
        },
        ['projectId', 'resourcePath', 'digest'],
      );
      return;
    }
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

  async apply(
    projectId: string,
    harnessRoot: string,
    acpBindings?: Record<string, string>,
    decisionBindings?: Record<string, string>,
  ): Promise<HarnessReconciliationResult> {
    const analysis = await this.analyze(harnessRoot, projectId);
    if (analysis.result.conflicts.length || analysis.result.rejected.length) return analysis.result;
    const approved = analysis.documents.filter((item) => item.approved);
    if (!approved.length) return analysis.result;
    const snapshot = await this.snapshots.execute(projectId);
    this.projectDocuments(snapshot, approved);
    // Older Harness documents have ACP entries but no requirement collection.
    // They still require an explicit local binding; never use the source UUID.
    if (!analysis.documents.some((item) => item.type === 'acp-provider')) {
      const requirements = new Map((snapshot.harness.acpProviders ?? []).map((item) => [item.ref, item]));
      for (const agent of snapshot.harness.agents)
        for (const entry of agent.executionSequence ?? [])
          if (entry.type === 'acp') {
            const ref = snapshotExecutionBackendRef(entry);
            if (!requirements.has(ref)) requirements.set(ref, { ref, name: `ACP — ${agent.name}` });
          }
      if (requirements.size) snapshot.harness.acpProviders = [...requirements.values()];
    }
    await this.projectEvents(harnessRoot, snapshot);
    try {
      await this.applySnapshot.execute(projectId, snapshot, {
        reviewedHarness: true,
        ...(acpBindings ? { acpBindings } : {}),
        ...(decisionBindings ? { decisionBindings } : {}),
      });
      await this.persistStates(projectId, approved, 'applied', null);
    } catch (error) {
      await this.persistStates(projectId, approved, 'error', error instanceof Error ? error.message : String(error));
      throw error;
    }
    return this.inspect(harnessRoot, projectId);
  }

  private async persistStates(projectId: string, documents: Document[], status: 'applied' | 'error', error: string | null): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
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
        if (!declared.has(path))
          result.conflicts.push({
            path,
            message: 'resource file is not declared in manifest.yaml',
          });
        else (stateByPath.get(path)?.appliedDigest ? result.updated : result.created).push(path);
        documents.push({
          path,
          type,
          value,
          digest,
          // Consent is project-wide; structural validation above remains mandatory.
          approved: declared.has(path),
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
    const merge = <T>(current: T[], incoming: Record<string, unknown>[]): T[] => {
      const merged = new Map<string | symbol, T>();
      for (const value of [...current, ...(incoming as T[])]) {
        const item = value as { ref?: string; artifact?: { ref?: string } };
        const ref = item.ref ?? item.artifact?.ref;
        merged.set(typeof ref === 'string' ? ref : Symbol(), value);
      }
      return [...merged.values()];
    };
    const grouped = new Map<HarnessResourceType, Record<string, unknown>[]>();
    for (const item of documents) grouped.set(item.type, [...(grouped.get(item.type) ?? []), item.value]);
    if (grouped.has('provider')) snapshot.harness.providers = merge(snapshot.harness.providers, grouped.get('provider')!);
    if (grouped.has('model')) snapshot.harness.models = merge(snapshot.harness.models, grouped.get('model')!);
    if (grouped.has('acp-provider')) snapshot.harness.acpProviders = merge(snapshot.harness.acpProviders ?? [], grouped.get('acp-provider')!);
    if (grouped.has('decision-model')) snapshot.harness.decisionModels = merge(snapshot.harness.decisionModels ?? [], grouped.get('decision-model')!);
    if (grouped.has('agent')) snapshot.harness.agents = merge(snapshot.harness.agents, grouped.get('agent')!);
    if (grouped.has('agency')) snapshot.harness.agencies = merge(snapshot.harness.agencies, grouped.get('agency')!);
    if (grouped.has('skill')) snapshot.harness.skills = merge(snapshot.harness.skills, grouped.get('skill')!);
    if (grouped.has('command')) snapshot.harness.commands = merge(snapshot.harness.commands, grouped.get('command')!);
    if (grouped.has('mcp')) snapshot.harness.mcps = merge(snapshot.harness.mcps, grouped.get('mcp')!);
    if (grouped.has('plugin')) snapshot.harness.plugins = merge(snapshot.harness.plugins, grouped.get('plugin')!);
    if (grouped.has('tool')) snapshot.harness.tools = merge(snapshot.harness.tools, grouped.get('tool')!);
    if (grouped.has('behavior')) snapshot.harness.behaviors = merge(snapshot.harness.behaviors, grouped.get('behavior')!);
    if (grouped.has('tool-pack')) snapshot.harness.toolPacks = merge(snapshot.harness.toolPacks, grouped.get('tool-pack')!);
    if (grouped.has('trigger')) snapshot.triggers = merge(snapshot.triggers, grouped.get('trigger')!);
    if (grouped.has('agent'))
      snapshot.meta.linkedAgentRefs = [...new Set([...snapshot.meta.linkedAgentRefs, ...grouped.get('agent')!.map((item) => String(item.ref))])];
    if (grouped.has('agency'))
      snapshot.meta.linkedAgencyRefs = [...new Set([...snapshot.meta.linkedAgencyRefs, ...grouped.get('agency')!.map((item) => String(item.ref))])];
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
      const scopeSetting = memories.find((value) => value.kind === 'scope-setting');
      if (scopeSetting)
        snapshot.memories.scopeSetting = {
          enabled: scopeSetting.enabled,
          maxContextEntries: scopeSetting.maxContextEntries,
          config: scopeSetting.config,
        } as ProjectSnapshot['memories']['scopeSetting'];
      snapshot.memories.entries = memories.filter(
        (value) => value.kind !== 'profile' && value.kind !== 'scope-setting',
      ) as ProjectSnapshot['memories']['entries'];
    }
    const workspace = grouped.get('workspace')?.[0];
    if (workspace)
      snapshot.workspaces = {
        bundles: workspace.bundles,
        lineages: workspace.lineages,
        revisionSets: workspace.revisionSets,
        promotions: workspace.promotions,
      } as ProjectSnapshot['workspaces'];
    if (grouped.has('recording')) snapshot.recordings = merge(snapshot.recordings, grouped.get('recording')!);
  }

  private async projectEvents(harnessRoot: string, snapshot: ProjectSnapshot): Promise<void> {
    const aliases = (await this.filesystem.readManifest(harnessRoot)).referenceAliases ?? {};
    const events: HarnessEventV1[] = [];
    for (const path of await this.filesystem.listEventFiles(harnessRoot)) {
      const event = HarnessEventV1Schema.parse(JSON.parse(await this.filesystem.readText(harnessRoot, path)));
      // Older task checkpoints incorrectly used the tool namespace for both
      // task and trace identities. Normalize only these typed event fields;
      // immutable journal files and arbitrary content remain untouched.
      if (event.type === 'task') {
        event.entityRef = this.legacyCheckpointRef(event.entityRef, 'task');
        if (typeof event.payload.ref === 'string') event.payload.ref = this.legacyCheckpointRef(event.payload.ref, 'task');
        if (typeof event.payload.traceRef === 'string') event.payload.traceRef = this.legacyCheckpointRef(event.payload.traceRef, 'trace');
      }
      event.entityRef = aliases[event.entityRef] ?? event.entityRef;
      event.payload = this.canonicalEventReferences(event.payload, aliases);
      events.push(event);
    }
    events.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
    const upsert = <T extends { ref: string }>(items: T[], value: T) => {
      const index = items.findIndex((item) => item.ref === value.ref);
      if (index >= 0) items[index] = value;
      else items.push(value);
    };
    // A conversation that has a complete snapshot event must ignore any legacy
    // per-turn patch events for the same ref, so stale/superseded turns from the
    // pre-single-file layout never resurrect after the authoritative snapshot.
    const completeConversationRefs = new Set(
      events.filter((event) => event.type === 'conversation' && !event.payload.patch).map((event) => String(event.payload.ref ?? event.entityRef)),
    );
    for (const event of events) {
      if (event.type === 'conversation') {
        const ref = String(event.payload.ref ?? event.entityRef);
        const patch = event.payload.patch as
          | {
              updatedAt?: string;
              messages?: ProjectSnapshot['conversations']['items'][number]['messages'];
            }
          | undefined;
        if (patch) {
          if (completeConversationRefs.has(ref)) continue;
          // Legacy per-turn patch event: merge messages into an existing
          // conversation. Retained only for harnesses written before the
          // single-file-per-conversation model.
          const conversation = snapshot.conversations.items.find((item) => item.ref === ref);
          if (!conversation) continue;
          const messages = new Map(conversation.messages.map((message) => [message.ref, message]));
          for (const message of patch.messages ?? []) messages.set(message.ref, message);
          conversation.messages = [...messages.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          conversation.updatedAt = patch.updatedAt ?? conversation.updatedAt;
        } else {
          // Complete conversation snapshot: replace by ref. Order messages
          // defensively; the writer already orders them by creation.
          const value = event.payload as ProjectSnapshot['conversations']['items'][number];
          if (Array.isArray(value.messages)) {
            value.messages = [...value.messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          }
          upsert(snapshot.conversations.items, value);
        }
      } else if (event.type === 'task') upsert(snapshot.tasks.items, event.payload as ProjectSnapshot['tasks']['items'][number]);
      else if (event.type === 'task-comment') upsert(snapshot.tasks.comments, event.payload as ProjectSnapshot['tasks']['comments'][number]);
      else if (event.type === 'trace') upsert(snapshot.tasks.traces, event.payload as ProjectSnapshot['tasks']['traces'][number]);
      else if (event.type === 'improvement') upsert(snapshot.improvements, event.payload as ProjectSnapshot['improvements'][number]);
    }
  }

  private canonicalEventReferences(payload: Record<string, unknown>, aliases: Record<string, string>): Record<string, unknown> {
    const result = { ...payload };
    // Only schema reference fields are identities. Never rewrite message text,
    // proposed changes, input/output or arbitrary structured content.
    for (const key of ['ref', 'targetRef', 'agencyRef', 'traceRef', 'taskRef', 'stepRef', 'conversationRef', 'wrapperStepRef']) {
      const value = result[key];
      if (typeof value === 'string') result[key] = aliases[value] ?? value;
    }
    for (const key of ['messages', 'evidence', 'invocationPath']) {
      if (Array.isArray(result[key]))
        result[key] = result[key].map((item) =>
          item && typeof item === 'object' ? this.canonicalEventReferences(item as Record<string, unknown>, aliases) : item,
        );
    }
    for (const key of ['patch', 'executionScope']) {
      const value = result[key];
      if (value && typeof value === 'object' && !Array.isArray(value)) result[key] = this.canonicalEventReferences(value as Record<string, unknown>, aliases);
    }
    return result;
  }

  private legacyCheckpointRef(ref: string, type: 'task' | 'trace'): string {
    return ref.startsWith('tool:') && z.uuid().safeParse(ref.slice(5)).success ? `${type}:${ref.slice(5)}` : ref;
  }

  private canonical(value: unknown): string {
    return canonicalHarnessValue(value);
  }
}
