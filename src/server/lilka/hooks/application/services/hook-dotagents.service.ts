import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, type Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import {
  type HookReferenceDescriber,
  type HookReferenceResolver,
  hookToPortableYaml,
  type PortableHookDefinitionRecord,
  parseHookYaml,
  portableDocumentToDraft,
  portableHookName,
} from '@/server/shared/dotagents';
import { HookActionGraphSchema } from '@/server/shared/hooks';
import { HookDefinitionEntity } from '../../domain/entities/hook-definition.entity';
import { HookConfigurationRepository } from '../../domain/hook-configuration.repository';

const HOOK_FILE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,120}\.(?:yaml|yml)$/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface HookDotAgentsFile {
  name: string;
  path: string;
  yaml: string;
}

/**
 * Projects project-scoped hooks to `.agents/hooks/*.yaml` and imports edits back
 * into SQLite. The YAML file is the shareable source; SQLite remains the runtime
 * index so hook execution never reads the filesystem in the hot path.
 */
@Injectable()
export class HookDotAgentsService {
  private readonly repository: HookConfigurationRepository;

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
    const projectId = await this.projectIdForOwner(definition.ownerType, definition.ownerId);
    if (!projectId) return;
    const root = await this.projectRoot(projectId);
    await unlink(join(root, 'hooks', this.hookFileName(definition))).catch(() => undefined);
  }

  async listFiles(projectId: string): Promise<HookDotAgentsFile[]> {
    const root = await this.projectRoot(projectId);
    const directory = join(root, 'hooks');
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const files: HookDotAgentsFile[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !HOOK_FILE_PATTERN.test(entry.name)) continue;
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

  async importFile(projectId: string, name: string, yaml: string, options: { userOwnerId?: string | null } = {}): Promise<{ created: boolean; id: string }> {
    const safeName = this.assertFileName(name);
    const document = parseHookYaml(yaml);
    const owner = await this.ownerForDocument(projectId, document, options.userOwnerId);
    const draft = portableDocumentToDraft(document, {
      resolveReference: await this.referenceResolver(projectId, document),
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

  async importAll(
    projectId: string,
    options: { userOwnerId?: string | null } = {},
  ): Promise<{ imported: number; created: number; diagnostics: Array<{ name: string; error: string }> }> {
    const files = await this.listFiles(projectId);
    const diagnostics: Array<{ name: string; error: string }> = [];
    let created = 0;
    let imported = 0;
    for (const file of files) {
      try {
        const result = await this.importFile(projectId, file.name, file.yaml, options);
        imported += 1;
        if (result.created) created += 1;
      } catch (error) {
        diagnostics.push({ name: file.name, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { imported, created, diagnostics };
  }

  async exportProject(projectId: string): Promise<{ exported: number; files: HookDotAgentsFile[] }> {
    const definitions = await this.repository.listForOwner('project', projectId);
    const files: HookDotAgentsFile[] = [];
    for (const definition of definitions) files.push(await this.exportHook(definition as PortableHookDefinitionRecord));
    return { exported: files.length, files };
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
    projectId: string,
    document: ReturnType<typeof parseHookYaml>,
    userOwnerId?: string | null,
  ): Promise<{ type: 'user' | 'project' | 'agent'; id: string }> {
    if (document.scope === 'agent') {
      if (!document.agent || !this.dataSource) throw new BadRequestException('HOOK_DOTAGENTS_AGENT_REQUIRED');
      const agent = await this.dataSource.getRepository(AgentEntity).findOne({ where: { name: document.agent, scopeProjectId: projectId as never } });
      if (!agent) throw new BadRequestException(`HOOK_DOTAGENTS_AGENT_NOT_FOUND:${document.agent}`);
      return { type: 'agent', id: agent.id };
    }
    if (document.scope === 'user') {
      if (!userOwnerId) throw new BadRequestException('HOOK_DOTAGENTS_USER_ACTOR_REQUIRED');
      return { type: 'user', id: userOwnerId };
    }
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
      if (config.kind === 'agent') return [{ kind: 'agent', id: config.agent.id }];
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
    return null;
  }

  private async referenceResolver(projectId: string, document: ReturnType<typeof parseHookYaml>): Promise<HookReferenceResolver> {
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
      const scopeColumn = kind === 'agent' ? 'scopeProjectId' : kind === 'agency' ? 'projectId' : kind === 'tool' ? 'projectId' : 'originProjectId';
      for (const name of names) {
        const scoped = await repository.findOne({ where: { name, [scopeColumn]: projectId } as never });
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

async function writeAtomically(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
  await rename(temporary, path);
}
