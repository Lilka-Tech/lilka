import { access, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, type Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import {
  type DotAgentsHookBindingsDocument,
  DOTAGENTS_DIR,
  type DotAgentsHookBundleDocument,
  type DotAgentsHookLockPackage,
  type HookReferenceDescriber,
  type HookReferenceResolver,
  hookToPortableYaml,
  type PortableHookDefinitionRecord,
  parseHookBindingsYaml,
  parseHookBundleYaml,
  parseHookLockfileYaml,
  parseHookYaml,
  portableDocumentToDraft,
  portableHookName,
} from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { HookActionGraphSchema } from '@/server/shared/hooks';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';
import { HookConfigurationRepository } from '../../domain/hook-configuration.repository';
import { resolveHookBindings } from '../planning/hook-binding-resolver';
import type { HookPlanDefinition } from '../planning/effective-hook-plan-resolver';
import { DotAgentsHookDefinitionSource } from '../../outbound/sources/dotagents-hook-definition.source';

const HOOK_FILE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,120}\.(?:yaml|yml)$/i;
/** Package metadata lives next to the hooks but is not a hook definition. */
const HOOK_METADATA_FILES = new Set(['bindings.yaml', 'hooks.lock.yaml']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface HookDotAgentsFile {
  name: string;
  path: string;
  yaml: string;
}

export type HookImportSummary = { imported: number; created: number; diagnostics: Array<{ name: string; error: string }> };

/**
 * Projects project-scoped hooks to `.agents/hooks/*.yaml` and imports edits back
 * into SQLite. The YAML file is the shareable source; SQLite remains the runtime
 * index so hook execution never reads the filesystem in the hot path.
 */
@Injectable()
export class HookDotAgentsService {
  private readonly repository: HookConfigurationRepository;
  private readonly definitionSources = new Map<string, DotAgentsHookDefinitionSource>();

  constructor(@Optional() @InjectDataSource() private readonly dataSource?: DataSource) {
    this.repository = new HookConfigurationRepository(dataSource as DataSource);
  }

  async exportHook(definition: PortableHookDefinitionRecord): Promise<HookDotAgentsFile> {
    const projectId = await this.projectIdForOwner(definition.ownerType, definition.ownerId);
    if (!projectId) throw new BadRequestException('HOOK_DOTAGENTS_REQUIRES_PROJECT');
    const root = await this.projectRoot(projectId);
    const fileName = this.hookFileName(definition);
    const name = fileName.replace(/\.ya?ml$/i, '');
    const path = join(root, 'hooks', fileName);
    const describe = await this.referenceDescriber(definition);
    const agentName = definition.ownerType === 'agent' ? await this.agentName(definition.ownerId) : undefined;
    const existingSource = await readFile(path, 'utf8').catch(() => null);
    const yaml = hookToPortableYaml(definition, { name, agentName, describeReference: describe, existingSource });
    await writeAtomically(path, yaml);
    // Remember the file identity so the next startup import updates this row
    // instead of creating a duplicate from the YAML.
    if (definition.migrationSource?.kind !== 'dotagents-hook' || definition.migrationSource.id !== fileName) {
      await this.dataSource?.getRepository(HookDefinitionEntity).update(definition.id, {
        migrationSource: { kind: 'dotagents-hook', id: fileName },
      });
    }
    return { name, path, yaml };
  }

  async removeHook(definition: PortableHookDefinitionRecord): Promise<void> {
    const root = await this.ownerRoot({ type: definition.ownerType, id: definition.ownerId }).catch(() => null);
    if (!root) return;
    await unlink(join(root, 'hooks', this.hookFileName(definition))).catch(() => undefined);
  }

  async listFiles(projectId: string): Promise<HookDotAgentsFile[]> {
    return this.listFilesIn(await this.projectRoot(projectId));
  }

  /** Loose hook YAML files directly under `<root>/hooks`. */
  async listFilesIn(root: string): Promise<HookDotAgentsFile[]> {
    const directory = join(root, 'hooks');
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const files: HookDotAgentsFile[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !HOOK_FILE_PATTERN.test(entry.name) || HOOK_METADATA_FILES.has(entry.name)) continue;
      const path = join(directory, entry.name);
      files.push({ name: entry.name, path, yaml: await readFile(path, 'utf8') });
    }
    return files.sort((left, right) => left.name.localeCompare(right.name));
  }

  async writeFile(projectId: string, name: string, yaml: string, options: { expectedYaml?: string } = {}): Promise<HookDotAgentsFile> {
    const safeName = this.assertFileName(name);
    const root = await this.projectRoot(projectId);
    const path = join(root, 'hooks', safeName);
    if (options.expectedYaml !== undefined) {
      const current = await readFile(path, 'utf8').catch(() => null);
      if (current !== null && current.replaceAll('\r\n', '\n') !== options.expectedYaml.replaceAll('\r\n', '\n')) {
        throw new BadRequestException('HOOK_DOTAGENTS_CONFLICT');
      }
    }
    parseHookYaml(yaml);
    await writeAtomically(path, yaml);
    return { name: safeName, path, yaml };
  }

  /**
   * Writes one hook YAML into the `.agents/hooks` root of its owner scope
   * (user home, project workspace or the agent's project) and returns the path.
   */
  async writeOwnerHook(input: { owner: { type: 'user' | 'project' | 'agent'; id: string }; name: string; yaml: string }): Promise<string> {
    const safeName = this.assertFileName(input.name);
    parseHookYaml(input.yaml);
    const root = await this.ownerRoot(input.owner);
    const path = join(root, 'hooks', safeName);
    await writeAtomically(path, input.yaml);
    return path;
  }

  /** Overwrites the exact YAML a definition was read from. */
  async overwriteHookFile(path: string, yaml: string): Promise<void> {
    this.assertHookPath(path);
    parseHookYaml(yaml);
    await writeAtomically(path, yaml);
  }

  /** Removes the exact YAML a definition was read from. */
  async removeHookFile(path: string): Promise<void> {
    this.assertHookPath(path);
    await unlink(path).catch(() => undefined);
  }

  private assertHookPath(path: string): void {
    const normalized = path.replaceAll('\\', '/');
    if (!/\.(?:yaml|yml)$/i.test(normalized) || !normalized.includes('/.agents/hooks/'))
      throw new BadRequestException('HOOK_DOTAGENTS_PATH_INVALID');
  }

  /** Global scan across the user home and every project, for id-based reads. */
  async findDefinitionById(id: string): Promise<HookPlanDefinition | null> {
    if (!this.dataSource) return null;
    const projects = await this.dataSource.getRepository(ProjectEntity).find();
    const source = new DotAgentsHookDefinitionSource({
      roots: async () => [
        { scope: 'user', root: resolveDotAgentsUserRoot() },
        ...projects.flatMap((project) =>
          project.localFolderPath
            ? [{ scope: 'project' as const, root: join(project.localFolderPath, DOTAGENTS_DIR), projectId: project.id }]
            : [],
        ),
      ],
      owners: () => ({ user: '', project: '', agent: '' }),
      resolveAgent: async (name) => (await this.dataSource?.getRepository(AgentEntity).findOne({ where: { name } }))?.id ?? null,
    });
    return source.findDefinition(id);
  }

  /** File-backed hook definitions owned by one scope, with UUID identities. */
  async listOwnerDefinitions(owner: { type: 'user' | 'project' | 'agent'; id: string }): Promise<HookPlanDefinition[]> {
    const key = `${owner.type}:${owner.id}`;
    let source = this.definitionSources.get(key);
    if (!source) {
      const projectRoot = owner.type === 'user' ? null : await this.ownerRoot(owner);
      source = new DotAgentsHookDefinitionSource({
        roots: async () => [
          ...(projectRoot ? [{ scope: 'project' as const, root: projectRoot }] : []),
          { scope: 'user' as const, root: resolveDotAgentsUserRoot() },
        ],
        owners: () => ({
          user: owner.type === 'user' ? owner.id : '',
          project: owner.type === 'project' ? owner.id : '',
          agent: owner.type === 'agent' ? owner.id : '',
        }),
      });
      if (this.definitionSources.size > 64) this.definitionSources.clear();
      this.definitionSources.set(key, source);
    }
    return source.listForOwner(owner.type, owner.id);
  }

  private async ownerRoot(owner: { type: 'user' | 'project' | 'agent'; id: string }): Promise<string> {
    if (owner.type === 'user') return resolveDotAgentsUserRoot();
    const projectId =
      owner.type === 'project' ? owner.id : (await this.dataSource?.getRepository(AgentEntity).findOneBy({ id: owner.id as never }))?.scopeProjectId;
    if (!projectId) throw new BadRequestException('HOOK_DOTAGENTS_REQUIRES_PROJECT');
    return this.projectRoot(projectId);
  }

  async importFile(projectId: string, name: string, yaml: string, options: { userOwnerId?: string | null } = {}): Promise<{ created: boolean; id: string }> {
    return this.importPortable({ projectId, name, yaml, ...options });
  }

  /**
   * Imports one portable hook document. `ownerOverride` and `sourceId` let a
   * hook bundle materialize under an explicit agent/project owner regardless of
   * the document's own scope, while keeping a stable migration identity.
   */
  async importPortable(input: {
    projectId: string | null;
    name: string;
    yaml: string;
    userOwnerId?: string | null;
    ownerOverride?: { type: 'user' | 'project' | 'agent'; id: string };
    sourceId?: string;
  }): Promise<{ created: boolean; id: string }> {
    const safeName = input.sourceId ? this.assertSourceId(input.sourceId) : this.assertFileName(input.name);
    const document = parseHookYaml(input.yaml);
    const owner = input.ownerOverride ?? (await this.ownerForDocument(input.projectId, document, input.userOwnerId));
    const draft = portableDocumentToDraft(document, {
      resolveReference: await this.referenceResolver(input.projectId, document),
    });
    const graph = HookActionGraphSchema.safeParse(draft.actions.map((action) => ({ action: action.config, failurePolicy: action.failurePolicy })));
    if (!graph.success) throw new BadRequestException(graph.error.issues[0]?.message ?? 'HOOK_DOTAGENTS_INVALID');
    const migrationSource = { kind: 'dotagents-hook', id: safeName };
    const existing = await this.findBySource(owner.type, owner.id, safeName);
    const actions = draft.actions.map((action) => ({
      id: action.id,
      kind: action.config.kind,
      enabled: action.enabled,
      order: action.order,
      parallel: action.parallel,
      condition: action.condition,
      config: action.config,
      failurePolicy: action.failurePolicy,
      revision: 1,
    }));
    if (existing) {
      await this.repository.replaceDefinition(
        existing.id,
        existing.revision,
        {
          event: draft.event,
          resolution: draft.resolution,
          enabled: draft.enabled,
          order: draft.order,
          condition: draft.condition,
          decisionPrelude: (document.decision_prelude ?? null) as never,
        },
        actions,
      );
      await this.dataSource?.getRepository(HookDefinitionEntity).update(existing.id, { migrationSource });
      return { created: false, id: existing.id };
    }
    const created = await this.repository.createDefinition(
      {
        ownerType: owner.type,
        ownerId: owner.id,
        event: draft.event,
        resolution: draft.resolution,
        enabled: draft.enabled,
        order: draft.order,
        condition: draft.condition,
        decisionPrelude: (document.decision_prelude ?? null) as never,
        revision: 1,
        migrationSource,
      },
      actions,
    );
    return { created: true, id: created.id };
  }

  async importAll(projectId: string, options: { userOwnerId?: string | null } = {}): Promise<HookImportSummary> {
    const root = await this.projectRoot(projectId);
    const loose = await this.importDirectory(root, projectId, options);
    const agents = this.dataSource
      ? await this.dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: projectId as never }, select: { id: true, name: true } })
      : [];
    const bundles = await this.importBundles({ projectId, root, userOwnerId: options.userOwnerId, agents });
    return mergeSummaries(loose, bundles);
  }

  /**
   * Imports the user-scope `.agents/hooks`: loose YAML plus bundles bound to
   * agents. Agent names in bindings resolve globally because user hooks are not
   * owned by one project.
   */
  async importUserScope(options: { userOwnerId?: string | null } = {}): Promise<HookImportSummary> {
    const root = resolveDotAgentsUserRoot();
    const loose = await this.importDirectory(root, null, options);
    const diagnostics: Array<{ name: string; error: string }> = [];
    const agents: Array<{ id: string; name: string }> = [];
    const bindings = await this.readBindings(root).catch(() => null);
    for (const name of Object.keys(bindings?.agents ?? {})) {
      const found = await this.dataSource?.getRepository(AgentEntity).find({ where: { name } });
      if (!found?.length) diagnostics.push({ name, error: 'HOOK_DOTAGENTS_AGENT_NOT_FOUND' });
      else if (found.length > 1) diagnostics.push({ name, error: 'HOOK_DOTAGENTS_AGENT_AMBIGUOUS' });
      else agents.push({ id: found[0].id, name: found[0].name });
    }
    if (bindings?.project) diagnostics.push({ name: 'project', error: 'HOOK_DOTAGENTS_PROJECT_SCOPE_REQUIRED' });
    const bundles = await this.importBundles({ projectId: null, root, userOwnerId: options.userOwnerId, agents });
    return mergeSummaries(mergeSummaries(loose, { imported: 0, created: 0, diagnostics }), bundles);
  }

  private async importDirectory(root: string, projectId: string | null, options: { userOwnerId?: string | null }): Promise<HookImportSummary> {
    const diagnostics: Array<{ name: string; error: string }> = [];
    let created = 0;
    let imported = 0;
    for (const file of await this.listFilesIn(root)) {
      try {
        const result = await this.importPortable({ projectId, name: file.name, yaml: file.yaml, ...options });
        imported += 1;
        if (result.created) created += 1;
      } catch (error) {
        diagnostics.push({ name: file.name, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { imported, created, diagnostics };
  }

  /**
   * Materializes the hooks of every bundle bound to an agent. The effective set
   * is resolved per agent (project bindings are inherited, `override` replaces
   * them), so an agent that overrides never receives the inherited hooks.
   */
  private async importBundles(input: {
    projectId: string | null;
    root: string;
    userOwnerId?: string | null;
    agents: Array<{ id: string; name: string }>;
  }): Promise<HookImportSummary> {
    const diagnostics: Array<{ name: string; error: string }> = [];
    let created = 0;
    let imported = 0;
    const bindings = await this.readBindings(input.root).catch((error: unknown) => {
      diagnostics.push({ name: 'bindings.yaml', error: error instanceof Error ? error.message : String(error) });
      return null;
    });
    if (!bindings) return { imported, created, diagnostics };
    const packages = await this.readLockfile(input.root).catch((error: unknown) => {
      diagnostics.push({ name: 'hooks.lock.yaml', error: error instanceof Error ? error.message : String(error) });
      return [] as DotAgentsHookLockPackage[];
    });

    const findPackage = (ref: { name: string; version?: string }) =>
      packages
        .filter((pkg) => pkg.name === ref.name && (!ref.version || pkg.version === ref.version))
        .sort((left, right) => right.version.localeCompare(left.version, undefined, { numeric: true }))[0];

    const importBundle = async (ref: { name: string; version?: string }, owner: { type: 'project' | 'agent'; id: string }) => {
      const locked = findPackage(ref);
      if (!locked) {
        diagnostics.push({ name: ref.name, error: 'HOOK_BUNDLE_NOT_INSTALLED' });
        return;
      }
      try {
        const bundle = await this.readBundle(join(input.root, 'hooks', locked.path));
        for (const hook of bundle.hooks) {
          const yaml = await readFile(join(input.root, 'hooks', locked.path, hook.file), 'utf8');
          const result = await this.importPortable({
            projectId: input.projectId,
            name: `${bundle.name}-${hook.name}.yaml`,
            yaml,
            userOwnerId: input.userOwnerId,
            ownerOverride: owner,
            sourceId: `${bundle.name}/${hook.name}`,
          });
          imported += 1;
          if (result.created) created += 1;
        }
      } catch (error) {
        diagnostics.push({ name: ref.name, error: error instanceof Error ? error.message : String(error) });
      }
    };

    for (const agent of input.agents) {
      const resolved = resolveHookBindings({ document: bindings as never, agent: agent.name });
      for (const ref of resolved.bundles) await importBundle(ref, { type: 'agent', id: agent.id });
    }
    if (input.agents.length === 0 && bindings.project && input.projectId) {
      for (const ref of bindings.project.bundles) await importBundle(ref, { type: 'project', id: input.projectId });
    }
    return { imported, created, diagnostics };
  }

  private async readBindings(root: string): Promise<DotAgentsHookBindingsDocument | null> {
    const source = await readFile(join(root, 'hooks', 'bindings.yaml'), 'utf8').catch(() => null);
    return source ? parseHookBindingsYaml(source) : null;
  }

  private async readLockfile(root: string): Promise<DotAgentsHookLockPackage[]> {
    const source = await readFile(join(root, 'hooks', 'hooks.lock.yaml'), 'utf8').catch(() => null);
    return source ? parseHookLockfileYaml(source).packages : [];
  }

  private async readBundle(root: string): Promise<DotAgentsHookBundleDocument> {
    return parseHookBundleYaml(await readFile(join(root, 'bundle.yaml'), 'utf8'));
  }

  async exportProject(projectId: string): Promise<{ exported: number; files: HookDotAgentsFile[] }> {
    const definitions = await this.repository.listForOwner('project', projectId);
    const files: HookDotAgentsFile[] = [];
    for (const definition of definitions) files.push(await this.exportHook(definition as PortableHookDefinitionRecord));
    return { exported: files.length, files };
  }

  /**
   * First-run install: when a project has no `.agents/hooks` directory yet, every
   * SQLite-owned definition (project and its agents) is written to YAML once.
   * Afterwards the YAML is the source and this returns null, so later edits and
   * deletions are never resurrected.
   */
  async exportIfUninitialized(projectId: string): Promise<{ exported: number } | null> {
    if (!this.dataSource) return null;
    const root = await this.projectRoot(projectId);
    if (
      await access(join(root, 'hooks'))
        .then(() => true)
        .catch(() => false)
    )
      return null;
    let exported = 0;
    for (const definition of await this.repository.listForOwner('project', projectId)) {
      await this.exportHook(definition as PortableHookDefinitionRecord);
      exported += 1;
    }
    const agents = await this.dataSource.getRepository(AgentEntity).find({ where: { scopeProjectId: projectId as never } });
    for (const agent of agents) {
      for (const definition of await this.repository.listForOwner('agent', agent.id)) {
        await this.exportHook(definition as PortableHookDefinitionRecord);
        exported += 1;
      }
    }
    return { exported };
  }

  /** Read a hook definition from SQLite and write its current YAML projection. */
  async exportById(definitionId: string): Promise<HookDotAgentsFile> {
    const definition = await this.repository.findDefinition(definitionId);
    if (!definition) throw new NotFoundException('HOOK_NOT_FOUND');
    return this.exportHook(definition as PortableHookDefinitionRecord);
  }

  private async findBySource(ownerType: 'user' | 'project' | 'agent', ownerId: string, name: string): Promise<HookDefinitionEntity | null> {
    if (!this.dataSource) return null;
    const rows = await this.dataSource.getRepository(HookDefinitionEntity).find({ where: { ownerType, ownerId }, relations: { actions: true } });
    return rows.find((row) => row.migrationSource?.kind === 'dotagents-hook' && row.migrationSource.id === name) ?? null;
  }

  private async ownerForDocument(
    projectId: string | null,
    document: ReturnType<typeof parseHookYaml>,
    userOwnerId?: string | null,
  ): Promise<{ type: 'user' | 'project' | 'agent'; id: string }> {
    if (document.scope === 'agent') {
      if (!document.agent || !this.dataSource) throw new BadRequestException('HOOK_DOTAGENTS_AGENT_REQUIRED');
      const agents = await this.dataSource
        .getRepository(AgentEntity)
        .find({ where: (projectId ? { name: document.agent, scopeProjectId: projectId } : { name: document.agent }) as never });
      if (agents.length > 1) throw new BadRequestException(`HOOK_DOTAGENTS_AGENT_AMBIGUOUS:${document.agent}`);
      if (!agents.length) throw new BadRequestException(`HOOK_DOTAGENTS_AGENT_NOT_FOUND:${document.agent}`);
      return { type: 'agent', id: agents[0].id };
    }
    if (document.scope === 'user') {
      if (!userOwnerId) throw new BadRequestException('HOOK_DOTAGENTS_USER_ACTOR_REQUIRED');
      return { type: 'user', id: userOwnerId };
    }
    if (!projectId) throw new BadRequestException('HOOK_DOTAGENTS_PROJECT_SCOPE_REQUIRED');
    return { type: 'project', id: projectId };
  }

  private hookFileName(definition: PortableHookDefinitionRecord): string {
    const source = definition.migrationSource?.kind === 'dotagents-hook' ? definition.migrationSource.id : null;
    const extension = source && /\.ya?ml$/i.test(source) ? source.slice(source.lastIndexOf('.')) : '.yaml';
    return `${portableHookName(definition)}${extension}`;
  }

  private async agentName(agentId: string): Promise<string | undefined> {
    const agent = await this.dataSource?.getRepository(AgentEntity).findOneBy({ id: agentId as never });
    return agent?.name;
  }

  private assertFileName(name: string): string {
    const safe = basename(name);
    if (safe !== name || !HOOK_FILE_PATTERN.test(safe)) throw new BadRequestException('HOOK_DOTAGENTS_FILE_NAME_INVALID');
    return safe;
  }

  /** Bundle provenance ids are not file names, but must stay flat and bounded. */
  private assertSourceId(id: string): string {
    if (!id || id.length > 512 || id.includes('\0') || id.includes('/../') || id.startsWith('/') || id.includes('\\'))
      throw new BadRequestException('HOOK_DOTAGENTS_SOURCE_ID_INVALID');
    return id;
  }

  private async projectRoot(projectId: string): Promise<string> {
    if (!this.dataSource) throw new BadRequestException('HOOK_DOTAGENTS_UNAVAILABLE');
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId });
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    try {
      // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
      return (await new PortableRootResolver().resolveForProject(project)).root;
    } catch (error) {
      throw new BadRequestException(`HOOK_DOTAGENTS_REQUIRES_LOCAL_WORKSPACE: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async projectIdForOwner(ownerType: PortableHookDefinitionRecord['ownerType'], ownerId: string): Promise<string | null> {
    if (ownerType === 'project') return ownerId;
    if (ownerType === 'user') return null;
    if (!this.dataSource) return null;
    const agent = await this.dataSource.getRepository(AgentEntity).findOneBy({ id: ownerId as never });
    return agent?.scopeProjectId ?? null;
  }

  private async referenceDescriber(definition: PortableHookDefinitionRecord): Promise<HookReferenceDescriber> {
    if (!this.dataSource) return (_kind, id) => id;
    const ids = definition.actions.flatMap((action) => {
      const config = action.config;
      if (config.kind === 'agent') return [{ kind: 'agent', id: config.agent.id }, ...(config.model ? [{ kind: 'model', id: config.model.id }] : [])];
      if (config.kind === 'agency') return [{ kind: 'agency', id: config.agency.id }];
      if (config.kind === 'tool') return [{ kind: 'tool', id: config.tool.id }];
      if (config.kind === 'mcp') return [{ kind: 'mcp', id: config.server.id }];
      return [];
    });
    const names = new Map<string, string>();
    await this.namesFor(
      'agent',
      ids.filter((item) => item.kind === 'agent').map((item) => item.id),
      names,
    );
    await this.namesFor(
      'agency',
      ids.filter((item) => item.kind === 'agency').map((item) => item.id),
      names,
    );
    await this.namesFor(
      'tool',
      ids.filter((item) => item.kind === 'tool').map((item) => item.id),
      names,
    );
    await this.namesFor(
      'mcp',
      ids.filter((item) => item.kind === 'mcp').map((item) => item.id),
      names,
    );
    return (kind, id) => names.get(`${kind}:${id}`) ?? id;
  }

  private async namesFor(kind: string, ids: string[], target: Map<string, string>): Promise<void> {
    if (!this.dataSource || ids.length === 0) return;
    const repository = this.repositoryFor(kind);
    if (!repository) return;
    const rows = (await repository.find({ where: { id: In(ids) as never } })) as Array<{ id: string; name: string }>;
    for (const row of rows) target.set(`${kind}:${row.id}`, row.name);
  }

  private repositoryFor(kind: string): Repository<{ id: string; name: string }> | null {
    if (!this.dataSource) return null;
    if (kind === 'agent') return this.dataSource.getRepository(AgentEntity) as unknown as Repository<{ id: string; name: string }>;
    if (kind === 'agency') return this.dataSource.getRepository(AgencyEntity) as unknown as Repository<{ id: string; name: string }>;
    if (kind === 'tool') return this.dataSource.getRepository(ToolEntity) as unknown as Repository<{ id: string; name: string }>;
    if (kind === 'mcp') return this.dataSource.getRepository(McpEntity) as unknown as Repository<{ id: string; name: string }>;
    if (kind === 'model') return this.dataSource.getRepository(ModelEntity) as unknown as Repository<{ id: string; name: string }>;
    return null;
  }

  private async referenceResolver(projectId: string | null, document: ReturnType<typeof parseHookYaml>): Promise<HookReferenceResolver> {
    if (!this.dataSource) return (_kind, value) => value;
    const wanted = new Map<string, Set<string>>();
    for (const step of document.steps) {
      const action = step.action;
      const ref =
        action.kind === 'agent'
          ? (['agent', action.agent] as const)
          : action.kind === 'agency'
            ? (['agency', action.agency] as const)
            : action.kind === 'tool'
              ? (['tool', action.tool] as const)
              : action.kind === 'mcp'
                ? (['mcp', action.server] as const)
                : null;
      if (!ref) continue;
      const [kind, raw] = ref;
      const value = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
      if (UUID_PATTERN.test(value)) continue;
      const bucket = wanted.get(kind) ?? new Set<string>();
      bucket.add(value);
      wanted.set(kind, bucket);
    }
    const resolved = new Map<string, string>();
    for (const [kind, names] of wanted) {
      const repository = this.repositoryFor(kind);
      if (!repository || names.size === 0) continue;
      const scopeColumn =
        kind === 'agent' ? 'scopeProjectId' : kind === 'agency' ? 'projectId' : kind === 'tool' ? 'projectId' : kind === 'mcp' ? 'originProjectId' : null;
      for (const name of names) {
        const scoped = projectId && scopeColumn ? await repository.findOne({ where: { name, [scopeColumn]: projectId } as never }) : null;
        const global = scoped ?? (await repository.findOne({ where: { name } as never }));
        if (global) resolved.set(`${kind}:${name}`, global.id);
      }
    }
    return (kind, value) => {
      if (UUID_PATTERN.test(value)) return value;
      const id = resolved.get(`${kind}:${value}`);
      if (!id) throw new Error(`HOOK_DOTAGENTS_REFERENCE_NOT_FOUND:${kind}:${value}`);
      return id;
    };
  }
}

function mergeSummaries(left: HookImportSummary, right: HookImportSummary): HookImportSummary {
  return {
    imported: left.imported + right.imported,
    created: left.created + right.created,
    diagnostics: [...left.diagnostics, ...right.diagnostics],
  };
}

async function writeAtomically(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
  await rename(temporary, path);
}
