import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { portableCognitiveEngines } from '@/server/shared/portable/cognitive-policy.schema';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { deletePortableResource, type PortableManifest, type PortableResourceIndexEntry } from '../portable/portable-manifest.schema';
import { PortableManifestStore } from '../portable/portable-manifest.store';
import { type PortableResourceState, reconcilePortableResource } from '../portable/portable-reconciler';
import { PortableConfigurationImport, PortableConfigurationImportService } from './portable-configuration-import.service';
import { PortableConfigurationProjectionService } from './portable-configuration-projection.service';
import { publishPortableSkill, removePortableSkill } from './portable-skill-publication';

const CONFIG_KINDS = new Set(['instructions', 'skill', 'guide', 'agent', 'agency']);
const identity = (value: Pick<PortableConfigurationImport, 'kind' | 'id'>) => `${value.kind}:${value.id.toLocaleLowerCase()}`;
const stableId = (ref: string) => (ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref).toLocaleLowerCase();
const ref = (kind: string, id: string) => (id.includes(':') ? id : `${kind}:${id}`);

interface ConfigurationConflict {
  identity: string;
  reason: string;
  baseDigest: string | null;
  localDigest: string | null;
  filesystemDigest: string | null;
}

export interface PortableConfigurationReconciliationResult {
  snapshot: ProjectSnapshot;
  manifest: PortableManifest;
  filesystemImports: number;
  localProjections: number;
  deletions: number;
  conflicts: ConfigurationConflict[];
  changedSnapshot: boolean;
  removedResources: Array<{ kind: string; ref: string }>;
}

/**
 * Reconciles the portable configuration tree against the last manifest
 * checkpoint. The temporary projection is important: it lets us compare the
 * database representation without touching the user's files first.
 */
@Injectable()
export class PortableConfigurationReconciliationService {
  constructor(
    private readonly imports: PortableConfigurationImportService,
    private readonly projection: PortableConfigurationProjectionService,
    private readonly manifests: PortableManifestStore,
    private readonly filesystem: PortableFilesystem,
    @Optional() private readonly dataSource?: DataSource,
  ) {}

  private checkpointRoot(projectId: string, root: string): string {
    const key = createHash('sha256')
      .update(`${projectId}\0${resolve(root)}`)
      .digest('hex');
    return join(resolve(process.env.LILKA_DATA_DIR?.trim() || join(homedir(), '.lilka')), 'portable', 'configuration', key);
  }

  /** Called while the portable-root OS lock is held. A shared manifest is an
   * index, never evidence of what this installation has already imported. */
  async synchronize(
    root: string,
    projectId: string,
    build: () => Promise<ProjectSnapshot>,
    apply: (snapshot: ProjectSnapshot, removedResources: Array<{ kind: string; ref: string }>) => Promise<unknown>,
  ): Promise<PortableConfigurationReconciliationResult> {
    const synchronize = () => this.synchronizeOwned(root, projectId, build, apply);
    return this.dataSource ? serializeDataSourceWrite(this.dataSource, synchronize) : synchronize();
  }

  private async synchronizeOwned(
    root: string,
    projectId: string,
    build: () => Promise<ProjectSnapshot>,
    apply: (snapshot: ProjectSnapshot, removedResources: Array<{ kind: string; ref: string }>) => Promise<unknown>,
  ): Promise<PortableConfigurationReconciliationResult> {
    const checkpointRoot = this.checkpointRoot(projectId, root);
    const previous = await readFile(join(checkpointRoot, 'checkpoint.json'), 'utf8')
      .then(
        (source) =>
          JSON.parse(source) as {
            resources: PortableResourceIndexEntry[];
            localResources?: PortableResourceIndexEntry[];
          },
      )
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
    const source = await build();
    const observedManifest = await this.manifests.read(root);
    const result = await this.reconcile(root, source, observedManifest, previous?.resources ?? [], previous?.localResources);
    if (result.changedSnapshot) await apply(result.snapshot, result.removedResources);
    await this.manifests.write(root, result.manifest, { expected: observedManifest });
    // Keep conflicting resources at their common ancestor. Both candidates
    // remain intact until a deliberate edit resolves the conflict.
    const localPreview = await this.previewSnapshot(await build());
    const conflictKeys = new Set(result.conflicts.map((item) => item.identity));
    const localResources = localPreview.map((item) => ({
      ...item,
      generation: 1,
      dbRevision: null,
      extensions: {},
    }));
    const retainedLocal = [
      ...localResources.filter((item) => !conflictKeys.has(`${item.kind}:${item.id.toLocaleLowerCase()}`)),
      ...(previous?.localResources ?? []).filter((item) => conflictKeys.has(`${item.kind}:${item.id.toLocaleLowerCase()}`)),
    ];
    await this.filesystem.writeTextAtomic(
      checkpointRoot,
      'checkpoint.json',
      `${JSON.stringify({ resources: result.manifest.resources, localResources: retainedLocal })}\n`,
    );
    return result;
  }

  async checkpoint(root: string, projectId: string, manifest: PortableManifest): Promise<void> {
    await this.filesystem.writeTextAtomic(
      this.checkpointRoot(projectId, root),
      'checkpoint.json',
      `${JSON.stringify({ resources: manifest.resources, localResources: manifest.resources })}\n`,
    );
  }

  async inspectDecisionRequirements(root: string): Promise<NonNullable<ProjectSnapshot['harness']['decisionModels']>> {
    const requirements = new Map<string, NonNullable<ProjectSnapshot['harness']['decisionModels']>[number]>();
    for (const document of await this.imports.inspect(root)) {
      if (document.kind !== 'agent') continue;
      const refs = new Set(
        portableCognitiveEngines(document.document.config.cognitivePolicy)
          .filter((engine) => engine.kind === 'decision')
          .map((engine) => engine.ref),
      );
      for (const requirement of document.document.config.decisionRequirements ?? []) {
        if (refs.size > 0 && !refs.has(requirement.ref)) continue;
        const existing = requirements.get(requirement.ref);
        if (existing && (existing.backendKind !== requirement.backendKind || existing.externalModelId !== requirement.externalModelId))
          throw new Error(`Conflicting cognitive decision requirement: ${requirement.ref}`);
        requirements.set(requirement.ref, requirement);
      }
    }
    return [...requirements.values()];
  }

  async previewSnapshot(snapshot: ProjectSnapshot): Promise<
    Array<{
      kind: string;
      id: string;
      path: string;
      digest: string;
      bytes: number;
    }>
  > {
    const temporary = await mkdtemp(join(tmpdir(), 'lilka-portable-preview-'));
    try {
      await this.projection.project(temporary, snapshot);
      const values = await this.imports.inspect(temporary);
      return await Promise.all(
        values.map(async (value) => ({
          kind: value.kind,
          id: value.id,
          path: value.path,
          digest: value.digest,
          bytes:
            value.kind === 'skill'
              ? value.files.reduce((total, file) => total + Buffer.byteLength(file.content), 0)
              : Buffer.byteLength(await this.filesystem.readText(temporary, value.path)),
        })),
      );
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  async reconcile(
    root: string,
    sourceSnapshot: ProjectSnapshot,
    sourceManifest?: PortableManifest,
    privateResources?: PortableResourceIndexEntry[],
    privateLocalResources?: PortableResourceIndexEntry[],
  ): Promise<PortableConfigurationReconciliationResult> {
    const manifest = sourceManifest ?? (await this.manifests.read(root));
    const temporary = await mkdtemp(join(tmpdir(), 'lilka-portable-reconcile-'));
    try {
      await this.projection.project(temporary, sourceSnapshot);
      const [localValues, filesystemValues] = await Promise.all([this.imports.inspect(temporary), this.imports.inspect(root)]);
      const local = new Map(localValues.map((value) => [identity(value), value]));
      const filesystem = new Map(filesystemValues.map((value) => [identity(value), value]));
      const base = new Map(
        (privateResources ?? manifest.resources)
          .filter((item) => CONFIG_KINDS.has(item.kind))
          .map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item]),
      );
      const localBase = new Map((privateLocalResources ?? []).map((item) => [`${item.kind}:${item.id.toLocaleLowerCase()}`, item]));
      const keys = [...new Set([...base.keys(), ...local.keys(), ...filesystem.keys()])].sort();
      let snapshot = structuredClone(sourceSnapshot);
      let filesystemImports = 0;
      let localProjections = 0;
      let deletions = 0;
      let changedSnapshot = false;
      const conflicts: ConfigurationConflict[] = [];
      const removedResources: Array<{ kind: string; ref: string }> = [];
      const nextResources = manifest.resources.filter((item) => !CONFIG_KINDS.has(item.kind));
      let nextManifest = manifest;

      for (const key of keys) {
        const previous = base.get(key) ?? null;
        const localValue = local.get(key) ?? null;
        const filesystemValue = filesystem.get(key) ?? null;
        const generation = previous?.generation ?? 1;
        const tombstoneGeneration = manifest.tombstones.find((item) => `${item.kind}:${item.id.toLocaleLowerCase()}` === key)?.generation;
        const localState = this.stateFromImport(localValue, generation);
        if (localState && previous && localBase.get(key)?.digest === localState.digest) localState.digest = previous.digest;
        const decision = reconcilePortableResource({
          base: this.state(previous),
          local: localState,
          filesystem: this.stateFromImport(filesystemValue, generation),
          tombstoneGeneration,
        });
        if (decision.action === 'conflict' || decision.action === 'reject') {
          conflicts.push({
            identity: key,
            reason: decision.reason,
            baseDigest: previous?.digest ?? null,
            localDigest: localState?.digest ?? null,
            filesystemDigest: filesystemValue?.digest ?? null,
          });
          if (previous) nextResources.push(previous);
          continue;
        }
        if (decision.action === 'import-filesystem' && filesystemValue) {
          snapshot = this.apply(snapshot, filesystemValue);
          changedSnapshot = true;
          filesystemImports++;
        } else if (decision.action === 'project-rename' && filesystemValue) {
          snapshot = this.apply(snapshot, filesystemValue);
          changedSnapshot = true;
          filesystemImports++;
        } else if (decision.action === 'project-local' && localValue) {
          await this.copy(temporary, root, localValue);
          localProjections++;
        } else if (decision.action === 'project-delete') {
          if (localValue)
            removedResources.push({
              kind: localValue.kind,
              ref: ref(localValue.kind, localValue.id),
            });
          if (tombstoneGeneration !== undefined) {
            if (filesystemValue) await this.removeResource(root, filesystemValue);
            if (localValue) {
              snapshot = this.remove(snapshot, localValue.kind, localValue.id);
              changedSnapshot = true;
            }
          } else if (localValue && !filesystemValue) {
            snapshot = this.remove(snapshot, localValue.kind, localValue.id);
            changedSnapshot = true;
          } else if (filesystemValue && !localValue) {
            await this.removeResource(root, filesystemValue);
          }
          if (previous)
            nextManifest = deletePortableResource(nextManifest, {
              kind: previous.kind,
              id: previous.id,
            });
          deletions++;
          continue;
        }
        const effective = decision.action === 'project-local' ? localValue : (filesystemValue ?? localValue);
        if (effective) nextResources.push(this.index(effective, generation));
      }

      const indexChanged =
        JSON.stringify(nextResources) !== JSON.stringify(manifest.resources) || JSON.stringify(nextManifest.tombstones) !== JSON.stringify(manifest.tombstones);
      nextManifest = {
        ...nextManifest,
        resources: nextResources,
        checkpoint: {
          reconciledAt: conflicts.length || !indexChanged ? manifest.checkpoint.reconciledAt : new Date().toISOString(),
          revision: conflicts.length || !indexChanged ? manifest.checkpoint.revision : manifest.checkpoint.revision + 1,
        },
        extensions: {
          ...nextManifest.extensions,
          'lilka:configuration-conflicts': conflicts.map((item) => ({
            ...item,
          })),
        },
      };
      return {
        snapshot: ProjectSnapshotSchema.parse(snapshot),
        manifest: nextManifest,
        filesystemImports,
        localProjections,
        deletions,
        conflicts,
        changedSnapshot,
        removedResources,
      };
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  private state(value: PortableResourceIndexEntry | null): PortableResourceState | null {
    return (
      value && {
        kind: value.kind,
        id: value.id,
        path: value.path,
        digest: value.digest,
        generation: value.generation,
        dbRevision: value.dbRevision,
      }
    );
  }

  private stateFromImport(value: PortableConfigurationImport | null, generation: number): PortableResourceState | null {
    return (
      value && {
        kind: value.kind,
        id: value.id,
        path: value.path,
        digest: value.digest,
        generation,
        dbRevision: null,
        executable: value.trustReviewRequired,
      }
    );
  }

  private index(value: PortableConfigurationImport, generation: number): PortableResourceIndexEntry {
    return {
      kind: value.kind,
      id: value.id,
      path: value.path,
      digest: value.digest,
      generation,
      dbRevision: null,
      extensions: {},
    };
  }

  private async copy(fromRoot: string, toRoot: string, value: PortableConfigurationImport): Promise<void> {
    if (value.kind === 'skill') {
      await publishPortableSkill(toRoot, this.filesystem, value.path, value.files);
      return;
    }
    await this.filesystem.writeTextAtomic(toRoot, value.path, await this.filesystem.readText(fromRoot, value.path));
  }

  private async removeResource(root: string, value: PortableConfigurationImport): Promise<void> {
    if (value.kind === 'skill') await removePortableSkill(root, this.filesystem, value.path);
    else await this.filesystem.remove(root, value.path);
  }

  private apply(snapshot: ProjectSnapshot, value: PortableConfigurationImport): ProjectSnapshot {
    const next = structuredClone(snapshot);
    if (value.kind === 'instructions') {
      const current = next.harness.guides.find((guide) => guide.kind === 'project-instructions');
      if (current)
        Object.assign(current, {
          content: value.content,
          sourceType: 'managed',
          sourcePath: null,
        });
      else
        next.harness.guides.push({
          ref: 'guide:project-instructions',
          name: 'agents.md',
          description: '',
          kind: 'project-instructions',
          sourceType: 'managed',
          sourcePath: null,
          content: value.content,
          loading: 'always',
          matchers: { intents: [], paths: [], tools: [] },
          isPublic: true,
          audience: 'all-project-agents',
          contentHash: value.digest,
          version: 1,
          bindings: [],
        });
    } else if (value.kind === 'skill') {
      const current = next.harness.skills.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const replacement = {
        ref: ref('skill', value.id),
        name: value.metadata?.name ?? current?.name ?? value.id,
        description: value.metadata?.description ?? current?.description ?? '',
        clonedFrom: value.metadata?.clonedFrom ?? current?.clonedFrom,
        files: value.files
          .filter((file) => file.path !== '.lilka-skill.json')
          .map((file) => ({
            ...file,
            path: file.path.toLowerCase() === 'skill.md' ? 'SKILL.md' : file.path,
          })),
      };
      if (current) Object.assign(current, replacement);
      else next.harness.skills.push(replacement);
    } else if (value.kind === 'guide') {
      const current = next.harness.guides.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const metadata = value.document.metadata;
      const replacement = {
        ref: ref('guide', value.id),
        name: metadata.name,
        description: metadata.description,
        kind: value.typeSlug,
        sourceType: 'managed' as const,
        sourcePath: null,
        content: value.document.content,
        loading: metadata.loading,
        matchers: {
          intents: metadata['intent-matchers'],
          paths: metadata['path-matchers'],
          tools: metadata['tool-matchers'],
        },
        isPublic: metadata.audience === 'all-project-agents',
        audience: metadata.audience,
        contentHash: value.digest,
        version: current?.version ?? 1,
        bindings: metadata['agent-ids'].map((id) => ({
          agentRef: ref('agent', id),
          alwaysLoadForAgent: metadata['always-load-for-agent-ids'].includes(id),
        })),
      };
      if (current) Object.assign(current, replacement);
      else next.harness.guides.push(replacement);
    } else if (value.kind === 'agent') {
      const current = next.harness.agents.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const config = value.document.config;
      for (const requirement of config.builtinToolDependencies ?? []) {
        if (!next.harness.builtinToolRequirements) next.harness.builtinToolRequirements = [];
        if (!next.harness.builtinToolRequirements.some((item) => item.ref === requirement.ref)) next.harness.builtinToolRequirements.push(requirement);
      }
      for (const requirement of config.modelDependencies ?? []) {
        if (!next.harness.modelRequirements) next.harness.modelRequirements = [];
        const existing = next.harness.modelRequirements.find((item) => item.ref === requirement.ref);
        if (existing && JSON.stringify(existing) !== JSON.stringify(requirement)) throw new Error(`Conflicting model requirement: ${requirement.ref}`);
        if (!existing) next.harness.modelRequirements.push(requirement);
      }
      for (const requirement of config.acpDependencies ?? []) {
        if (!next.harness.acpProviders) next.harness.acpProviders = [];
        if (!next.harness.acpProviders.some((item) => item.ref === requirement.ref)) next.harness.acpProviders.push(requirement);
      }
      if (config.decisionRequirements?.length) {
        const requirements = new Map(
          ((next.harness.decisionModels ?? []) as Array<{ ref: string; backendKind: string; externalModelId?: string }>).map((item) => [item.ref, item]),
        );
        const decisionRefs = new Set(
          portableCognitiveEngines(config.cognitivePolicy)
            .filter((engine) => engine.kind === 'decision')
            .map((engine) => engine.ref),
        );
        for (const incoming of config.decisionRequirements.filter((requirement) => decisionRefs.size === 0 || decisionRefs.has(requirement.ref))) {
          const existing = requirements.get(incoming.ref);
          if (existing && (existing.backendKind !== incoming.backendKind || existing.externalModelId !== incoming.externalModelId))
            throw new Error(`Conflicting cognitive decision requirement: ${incoming.ref}`);
          requirements.set(incoming.ref, incoming);
        }
        next.harness.decisionModels = [...requirements.values()];
      }
      const replacement = {
        ref: ref('agent', value.id),
        name: value.document.metadata.name,
        description: value.document.metadata.description,
        type: config.agentType ?? current?.type ?? 'internal',
        systemPrompt: value.document.systemPrompt,
        toolUseMode: config.toolUseMode,
        skillUseMode: config.skillUseMode,
        mcpUseMode: config.mcpUseMode,
        toolExecutionMode: config.toolExecutionMode,
        injectSkillMarkdown: config.injectSkillMarkdown,
        injectKnowledgeContext: config.injectKnowledgeContext,
        knowledgeLabRefs: config.knowledgeLabRefs,
        contextStrategy: config.contextStrategy,
        modelRef: config.modelRequirements[0] ?? null,
        temperature: config.generation.temperature,
        topP: config.generation.topP,
        presencePenalty: config.generation.presencePenalty,
        frequencyPenalty: config.generation.frequencyPenalty,
        reasoningEffort: config.generation.reasoningEffort,
        executionSequence: config.executionSequence as never[],
        executionStrategy: config.executionStrategy ?? null,
        decisionModelRef: config.decisionModelRef,
        decisionMode: config.decisionMode,
        decisionPolicy: config.decisionPolicy,
        toolPermissionRefs: config.toolRefs,
        advisorBindings: config.advisorBindings,
        mcpRefs: config.mcpRefs,
        skillRefs: config.skillRefs,
      };
      const cognitivePolicy = config.cognitivePolicy ?? null;
      if (current) {
        Object.assign(current, replacement);
        current.cognitivePolicy = cognitivePolicy;
      } else next.harness.agents.push({ ...replacement, cognitivePolicy } as never);
      if (!next.meta.linkedAgentRefs.includes(replacement.ref)) next.meta.linkedAgentRefs.push(replacement.ref);
    } else if (value.kind === 'agency') {
      const current = next.harness.agencies.find((item) => stableId(item.ref) === value.id.toLocaleLowerCase());
      const config = value.document.config;
      const replacement = {
        ref: ref('agency', value.id),
        name: value.document.metadata.name,
        description: value.document.metadata.description,
        outputFormat: config.output.format,
        entryStepRef: config.entryStepId,
        conversationProcessing: config.conversationProcessing ?? null,
        steps: config.steps.map((step) => ({
          ref: step.id,
          name: step.name,
          description: step.description,
          stepKind: step.kind,
          agentRef: step.agentRef,
          subAgencyRef: step.subAgencyRef,
          allowedNextStepRefs: step.allowedNextStepIds,
          maxRetries: step.maxRetries,
          curationStage: step.curationStage,
          parentRef: step.parentId,
        })),
        versions: config.versions ?? current?.versions ?? [],
      };
      if (current) Object.assign(current, replacement);
      else next.harness.agencies.push(replacement);
      if (!next.meta.linkedAgencyRefs.includes(replacement.ref)) next.meta.linkedAgencyRefs.push(replacement.ref);
    }
    return next;
  }

  private remove(snapshot: ProjectSnapshot, kind: PortableConfigurationImport['kind'], id: string): ProjectSnapshot {
    const next = structuredClone(snapshot);
    if (kind === 'instructions') next.harness.guides = next.harness.guides.filter((item) => item.kind !== 'project-instructions');
    else if (kind === 'skill') next.harness.skills = next.harness.skills.filter((item) => stableId(item.ref) !== id.toLocaleLowerCase());
    else if (kind === 'guide') next.harness.guides = next.harness.guides.filter((item) => stableId(item.ref) !== id.toLocaleLowerCase());
    else if (kind === 'agent') {
      next.harness.agents = next.harness.agents.filter((item) => stableId(item.ref) !== id.toLocaleLowerCase());
      next.meta.linkedAgentRefs = next.meta.linkedAgentRefs.filter((item) => stableId(item) !== id.toLocaleLowerCase());
    } else if (kind === 'agency') {
      next.harness.agencies = next.harness.agencies.filter((item) => stableId(item.ref) !== id.toLocaleLowerCase());
      next.meta.linkedAgencyRefs = next.meta.linkedAgencyRefs.filter((item) => stableId(item) !== id.toLocaleLowerCase());
    }
    return next;
  }
}
