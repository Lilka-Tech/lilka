import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type DeepPartial, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';
import { PluginEntity } from '@/server/lilka/plugins/domain/entities/plugin.entity';
import { PluginAgentBindingEntity } from '@/server/lilka/plugins/domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from '@/server/lilka/plugins/domain/entities/plugin-component.entity';
import { PluginRequirementEntity } from '@/server/lilka/plugins/domain/entities/plugin-requirement.entity';
import { PluginSecretEntity } from '@/server/lilka/plugins/domain/entities/plugin-secret.entity';
import { PluginVersionEntity } from '@/server/lilka/plugins/domain/entities/plugin-version.entity';
import type { NativePluginComponentDescriptor, NativePluginFormat, NativePluginInspection, PluginScope } from '@/server/lilka/plugins/domain/plugin.types';
import { NativePluginInspectorService } from '@/server/lilka/plugins/domain/services/native-plugin-inspector.service';
import { NativePluginStorageService } from '@/server/lilka/plugins/outbound/native-plugin-storage.service';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { skillStorageKey } from '@/server/lilka/skills/domain/services/skill-storage-root';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { PluginRequirementSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import type { SystemBehaviorPackage } from '@/server/shared/schemas/system-behavior-package.schema';
import type { SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import type { UUID } from '@/server/shared/types/uuid';

@Injectable()
export class NativePluginService {
  constructor(
    @InjectRepository(PluginEntity) private readonly plugins: Repository<PluginEntity>,
    @InjectRepository(PluginVersionEntity) private readonly versions: Repository<PluginVersionEntity>,
    @InjectRepository(PluginComponentEntity) private readonly components: Repository<PluginComponentEntity>,
    @InjectRepository(PluginAgentBindingEntity) private readonly bindings: Repository<PluginAgentBindingEntity>,
    @InjectRepository(PluginSecretEntity) private readonly secrets: Repository<PluginSecretEntity>,
    @InjectRepository(PluginRequirementEntity) private readonly requirements: Repository<PluginRequirementEntity>,
    private readonly dataSource: DataSource,
    private readonly storage: NativePluginStorageService,
    private readonly inspector: NativePluginInspectorService,
    private readonly createSkill: CreateSkillUseCase,
    private readonly createMcp: CreateMcpUseCase,
    private readonly mcpConnection: McpConnectionContract,
    @Optional() private readonly createAgent?: CreateAgentUseCase,
    @Optional() private readonly createCommand?: CreateCommandUseCase,
    @Optional() private readonly createTrigger?: CreateTriggerUseCase,
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly skillFiles?: SkillFileSyncService,
  ) {}

  async inspect(sourcePath: string, format?: NativePluginFormat): Promise<NativePluginInspection> {
    const staged = await this.storage.stage(sourcePath);
    try {
      return await this.inspector.inspect(staged.root, format);
    } finally {
      await staged.cleanup();
    }
  }

  async import(
    sourcePath: string,
    scope: PluginScope,
    projectId?: string | null,
    format?: NativePluginFormat,
    provenance = 'local-import',
    expected?: { digest: string; version: string },
  ) {
    if (scope === 'project' && !projectId) throw new BadRequestException('projectId is required for project-scoped plugins');
    if (scope === 'personal' && projectId) throw new BadRequestException('personal plugins cannot have projectId');
    const staged = await this.storage.stage(sourcePath);
    try {
      const inspection = await this.inspector.inspect(staged.root, format);
      this.applyScopePolicy(inspection, scope);
      const digest = await this.storage.digest(staged.root);
      if (expected && expected.digest !== `sha256:${digest}`) throw new BadRequestException('Marketplace plugin digest mismatch');
      if (expected && expected.version !== inspection.version) throw new BadRequestException('Marketplace plugin identity mismatch');
      const storagePath = await this.storage.commit(staged.root, digest);
      const namespaceBase = this.slug(inspection.name);
      const namespace = scope === 'project' ? `${namespaceBase}.${projectId}` : namespaceBase;
      return await serializeDataSourceWrite(this.dataSource, async () => {
        const existing = await this.plugins.findOne({ where: { namespace } });
        if (existing && existing.format !== inspection.format)
          throw new BadRequestException(`Plugin namespace ${namespace} already belongs to ${existing.format}`);
        return await this.dataSource.transaction(async (manager) => {
          const pluginRepo = manager.getRepository(PluginEntity);
          const versionRepo = manager.getRepository(PluginVersionEntity);
          const componentRepo = manager.getRepository(PluginComponentEntity);
          const plugin = await pluginRepo.save(
            pluginRepo.create({
              ...(existing ?? {}),
              namespace,
              name: inspection.name,
              description: inspection.description,
              format: inspection.format,
              scope,
              projectId: projectId ?? null,
              status: existing?.activeVersionId && existing.status !== 'removed' ? existing.status : 'review-required',
              trusted: existing?.status === 'removed' ? false : (existing?.trusted ?? false),
              degradedReason: existing?.status === 'removed' ? null : (existing?.degradedReason ?? null),
            }),
          );
          let version = await versionRepo.findOne({ where: { pluginId: plugin.id, digest } });
          let componentRows: PluginComponentEntity[];
          if (version) componentRows = await componentRepo.find({ where: { versionId: version.id } });
          else {
            const createdVersion = await versionRepo.save(
              versionRepo.create({
                pluginId: plugin.id,
                version: inspection.version,
                format: inspection.format,
                digest,
                storagePath,
                manifestPath: inspection.manifestPath,
                license: inspection.license,
                diagnostics: inspection.diagnostics,
                provenance,
              }),
            );
            version = createdVersion;
            componentRows = await componentRepo.save([
              ...inspection.components.map((component) =>
                componentRepo.create({
                  pluginId: plugin.id,
                  versionId: createdVersion.id,
                  componentRef: component.ref,
                  namespace: component.namespace.startsWith(`${namespaceBase}/`)
                    ? `${namespace}${component.namespace.slice(namespaceBase.length)}`
                    : component.namespace,
                  kind: component.kind,
                  name: component.name,
                  description: component.description,
                  sourcePath: component.sourcePath,
                  compatibility: component.compatibility,
                  config: component.config,
                  requiredSecrets: component.requiredSecrets,
                  projectionId: null,
                  projectionType: null,
                }),
              ),
              ...(inspection.systemBehaviors
                ? [
                    componentRepo.create({
                      pluginId: plugin.id,
                      versionId: createdVersion.id,
                      componentRef: 'package:system-behaviors',
                      namespace: `${namespace}/package/system-behaviors`,
                      kind: 'unknown',
                      name: 'System behaviors',
                      description: 'Global behavior overrides from plugin package',
                      sourcePath: null,
                      compatibility: 'supported',
                      config: { systemBehaviors: inspection.systemBehaviors },
                      requiredSecrets: [],
                      projectionId: null,
                      projectionType: null,
                    }),
                  ]
                : []),
            ]);
          }
          if (!plugin.activeVersionId) {
            plugin.activeVersionId = version.id;
            plugin.pendingVersionId = version.id;
          } else if (existing?.status === 'removed' || plugin.activeVersionId !== version.id) {
            plugin.pendingVersionId = version.id;
          }
          await pluginRepo.save(plugin);
          return this.toResponse(plugin, version, componentRows);
        });
      });
    } finally {
      await staged.cleanup();
    }
  }

  async list() {
    const plugins = await this.plugins.find({ order: { updatedAt: 'DESC' } });
    return Promise.all(plugins.filter((plugin) => plugin.status !== 'removed').map((plugin) => this.loadResponse(plugin)));
  }

  async portableRequirements(projectId: string, agentRefs: Map<string, string>) {
    const plugins = await this.plugins.find({ where: { projectId } });
    const output: Array<{
      ref: string;
      format: 'codex' | 'claude';
      version: string;
      digest: string;
      source: { type: 'git'; catalogId: string; commit: string } | { type: 'marketplace'; listingId: string } | { type: 'local-import' } | null;
      componentRefs: string[];
      bindings: Array<{ agentRef: string; componentRef: string }>;
      resolved: boolean;
    }> = [];
    for (const plugin of plugins.filter((item) => item.status !== 'removed' && item.activeVersionId)) {
      const version = await this.requireActiveVersion(plugin);
      const components = await this.components.find({ where: { versionId: version.id } });
      const componentRefById = new Map(components.map((component) => [component.id, component.componentRef]));
      const bindings = await this.bindings.find({ where: { pluginId: plugin.id, active: true } });
      const source = version.provenance.startsWith('marketplace:')
        ? { type: 'marketplace' as const, listingId: version.provenance.slice('marketplace:'.length) }
        : version.provenance.startsWith('git:')
          ? (() => {
              const body = version.provenance.slice(4);
              const [catalogId, commitAndPlugin] = body.split('@');
              const [commit] = (commitAndPlugin ?? '').split('#');
              return { type: 'git' as const, catalogId: catalogId ?? '', commit: commit ?? '' };
            })()
          : { type: 'local-import' as const };
      output.push({
        ref: `plugin:${plugin.namespace}`,
        format: plugin.format,
        version: version.version,
        digest: version.digest,
        source,
        componentRefs: components.filter((component) => component.compatibility === 'supported').map((component) => component.componentRef),
        bindings: bindings.flatMap((binding) => {
          const agentRef = agentRefs.get(binding.agentId);
          const componentRef = componentRefById.get(binding.componentId);
          return agentRef && componentRef ? [{ agentRef, componentRef }] : [];
        }),
        resolved: true,
      });
    }
    const installedByRef = new Map(output.map((item) => [item.ref, item]));
    const requirements = await this.requirements.find({ where: { projectId } });
    const required = requirements.map((requirement) => {
      const installed = installedByRef.get(requirement.requirementRef);
      return PluginRequirementSnapshotSchema.parse({
        ref: requirement.requirementRef,
        format: requirement.format,
        version: requirement.version,
        digest: requirement.digest,
        source: requirement.source,
        componentRefs: requirement.componentRefs,
        bindings: requirement.bindings,
        resolved:
          requirement.status === 'resolved' &&
          installed?.format === requirement.format &&
          installed.version === requirement.version &&
          installed.digest === requirement.digest,
      });
    });
    const requiredRefs = new Set(required.map((item) => item.ref));
    return [...output.filter((item) => !requiredRefs.has(item.ref)), ...required];
  }

  async applyPortableRequirements(
    projectId: string,
    requirements: Array<{
      ref: string;
      format: 'codex' | 'claude';
      version: string;
      digest: string;
      source: Record<string, unknown> | null;
      componentRefs: string[];
      bindings: Array<{ agentRef: string; componentRef: string }>;
    }>,
    agentIds: Map<string, string>,
  ) {
    for (const input of requirements) {
      const existing = await this.requirements.findOne({ where: { projectId, requirementRef: input.ref } });
      const pluginNamespace = input.ref.replace(/^plugin:/, '');
      const plugin = await this.plugins.findOne({ where: { namespace: pluginNamespace } });
      const version = plugin ? await this.versions.findOne({ where: { pluginId: plugin.id, digest: input.digest, format: input.format } }) : null;
      const status =
        !plugin || plugin.status === 'removed' ? 'unresolved' : !plugin.trusted || plugin.activeVersionId !== version?.id ? 'trust-required' : 'resolved';
      const requirement = await this.requirements.save(
        this.requirements.create({
          ...(existing ?? {}),
          projectId,
          requirementRef: input.ref,
          format: input.format,
          version: input.version,
          digest: input.digest,
          source: input.source,
          componentRefs: input.componentRefs,
          bindings: input.bindings,
          status,
          resolvedPluginId: plugin?.id ?? null,
          message: status === 'resolved' ? null : status === 'trust-required' ? 'Matching plugin requires trust review' : 'Matching plugin is not installed',
        }),
      );
      if (requirement.status !== 'resolved' || !version) continue;
      const components = await this.components.find({ where: { versionId: version.id } });
      const byRef = new Map(components.map((component) => [component.componentRef, component]));
      for (const binding of input.bindings) {
        const agentId = agentIds.get(binding.agentRef);
        const component = byRef.get(binding.componentRef);
        if (agentId && component?.projectionId) await this.bind(component.id, agentId);
      }
    }
  }

  async setTrust(pluginId: string, trusted: boolean) {
    return this.runProjectionTransaction(pluginId, (touchedSkills) => this.setTrustInTransaction(pluginId, trusted, touchedSkills));
  }

  private async setTrustInTransaction(pluginId: string, trusted: boolean, touchedSkills: Set<string>) {
    const plugin = await this.requirePlugin(pluginId);
    if (!trusted) {
      const components = await this.components.find({ where: { pluginId } });
      for (const component of components.filter((item) => item.projectionType === 'mcp' && item.projectionId)) {
        const id = component.projectionId as UUID;
        if (this.mcpConnection.isConnected(id)) await this.mcpConnection.disconnect(id);
      }
      await this.suspendBindings(pluginId, 'Plugin disabled');
      const triggerIds = components
        .filter((component) => component.projectionType === 'trigger' && component.projectionId)
        .map((component) => component.projectionId!);
      if (triggerIds.length) await this.dataSource.getRepository(TriggerEntity).update(triggerIds, { isActive: false });
      plugin.trusted = false;
      plugin.status = 'disabled';
      await this.plugins.save(plugin);
      return this.loadResponse(plugin);
    }
    const version = await this.requireActiveVersion(plugin);
    const components = await this.components.find({ where: { versionId: version.id } });
    const disabledBindings = (await this.bindings.find({ where: { pluginId, active: false } })).filter(
      (binding) => binding.degradedReason === 'Plugin disabled',
    );
    if (components.some((component) => component.compatibility === 'invalid'))
      throw new BadRequestException('Invalid components must be fixed before activation');
    const configured = new Set((await this.secrets.find({ where: { pluginId } })).map((secret) => secret.name));
    const missing = [...new Set(components.flatMap((component) => component.requiredSecrets))].filter((name) => !configured.has(name));
    if (missing.length > 0) throw new BadRequestException(`Required plugin secrets are not configured: ${missing.join(', ')}`);
    await this.validateProjectionInputs(plugin, components);
    for (const component of this.sortComponentsForProjection(components.filter((item) => item.compatibility === 'supported' && !item.projectionId)))
      await this.createProjection(plugin, version, component, touchedSkills);
    const behaviorComponent = components.find((item) => item.componentRef === 'package:system-behaviors');
    if (behaviorComponent?.config.systemBehaviors) {
      await this.applySystemBehaviorPackage(behaviorComponent.config.systemBehaviors as SystemBehaviorPackage, plugin.scope, plugin.projectId);
    }
    plugin.trusted = true;
    plugin.status = 'active';
    plugin.degradedReason = null;
    plugin.pendingVersionId = null;
    await this.plugins.save(plugin);
    for (const binding of disabledBindings) {
      const component = components.find((item) => item.id === binding.componentId);
      if (component?.projectionId) await this.bind(component.id, binding.agentId);
    }
    return this.loadResponse(plugin);
  }

  async listVersions(pluginId: string) {
    await this.requirePlugin(pluginId);
    return this.versions.find({ where: { pluginId }, order: { createdAt: 'DESC' } });
  }

  async diffVersion(pluginId: string, versionId: string) {
    const plugin = await this.requirePlugin(pluginId);
    const target = await this.versions.findOne({ where: { id: versionId, pluginId } });
    if (!target) throw new NotFoundException('Plugin version not found');
    const before = plugin.activeVersionId ? await this.components.find({ where: { versionId: plugin.activeVersionId } }) : [];
    const after = await this.components.find({ where: { versionId } });
    const previous = new Map(before.map((component) => [component.componentRef, component]));
    const next = new Map(after.map((component) => [component.componentRef, component]));
    const setDiff = (left: string[], right: string[]) => ({
      added: [...new Set(right)].filter((value) => !left.includes(value)).sort(),
      removed: [...new Set(left)].filter((value) => !right.includes(value)).sort(),
    });
    const collect = (items: PluginComponentEntity[], key: 'command' | 'url' | 'sourcePath') =>
      items.flatMap((component) => {
        const value = key === 'sourcePath' ? component.sourcePath : component.config[key];
        return typeof value === 'string' && value ? [value] : [];
      });
    return {
      pluginId,
      fromVersionId: plugin.activeVersionId,
      toVersionId: versionId,
      components: {
        added: [...next.keys()].filter((ref) => !previous.has(ref)).sort(),
        removed: [...previous.keys()].filter((ref) => !next.has(ref)).sort(),
        changed: [...next.keys()]
          .filter((ref) => previous.has(ref) && JSON.stringify(previous.get(ref)?.config) !== JSON.stringify(next.get(ref)?.config))
          .sort(),
      },
      commands: setDiff(collect(before, 'command'), collect(after, 'command')),
      hosts: setDiff(collect(before, 'url'), collect(after, 'url')),
      paths: setDiff(collect(before, 'sourcePath'), collect(after, 'sourcePath')),
      secrets: setDiff(
        before.flatMap((component) => component.requiredSecrets),
        after.flatMap((component) => component.requiredSecrets),
      ),
    };
  }

  async activateVersion(pluginId: string, versionId: string) {
    return this.runProjectionTransaction(pluginId, (touchedSkills) => this.activateVersionInTransaction(pluginId, versionId, touchedSkills));
  }

  private async activateVersionInTransaction(pluginId: string, versionId: string, touchedSkills: Set<string>) {
    const plugin = await this.requirePlugin(pluginId);
    const version = await this.versions.findOne({ where: { id: versionId, pluginId } });
    if (!version) throw new NotFoundException('Plugin version not found');
    const targetComponents = await this.components.find({ where: { versionId } });
    if (targetComponents.some((component) => component.compatibility === 'invalid'))
      throw new BadRequestException('Invalid components must be fixed before activation');
    const configured = new Set((await this.secrets.find({ where: { pluginId } })).map((secret) => secret.name));
    const missing = [...new Set(targetComponents.flatMap((component) => component.requiredSecrets))].filter((name) => !configured.has(name));
    if (missing.length) throw new BadRequestException(`Required plugin secrets are not configured: ${missing.join(', ')}`);
    await this.validateProjectionInputs(plugin, targetComponents);
    const currentComponents = await this.components.find({ where: { pluginId } });
    const componentById = new Map(currentComponents.map((component) => [component.id, component.componentRef]));
    const bindingsToRestore = (await this.bindings.find({ where: { pluginId, active: true } })).flatMap((binding) => {
      const componentRef = componentById.get(binding.componentId);
      return componentRef ? [{ agentId: binding.agentId, componentRef }] : [];
    });
    await this.retireProjections(pluginId, `Plugin ${plugin.name} changed version`);
    // Retired projections still own their directories. Release them before
    // creating the new version; the outer transaction restores their old files
    // from SQLite if any later projection or commit fails.
    for (const component of currentComponents) {
      if (component.projectionType !== 'skill' || !component.projectionId) continue;
      const storageKey = skillStorageKey({ name: component.namespace, originProjectId: plugin.projectId });
      touchedSkills.add(storageKey);
      await this.skillFiles?.removeSkillDirectory(storageKey);
    }
    try {
      for (const component of this.sortComponentsForProjection(targetComponents.filter((item) => item.compatibility === 'supported')))
        await this.createProjection(plugin, version, component, touchedSkills);
      const behaviorComponent = targetComponents.find((item) => item.componentRef === 'package:system-behaviors');
      if (behaviorComponent?.config.systemBehaviors) {
        await this.applySystemBehaviorPackage(behaviorComponent.config.systemBehaviors as SystemBehaviorPackage, plugin.scope, plugin.projectId);
      }
    } catch (error) {
      await this.retireProjections(pluginId, 'Activation failed');
      throw error;
    }
    plugin.activeVersionId = versionId;
    plugin.pendingVersionId = null;
    plugin.trusted = true;
    plugin.status = 'active';
    plugin.degradedReason = null;
    await this.plugins.save(plugin);
    const activatedByRef = new Map(targetComponents.map((component) => [component.componentRef, component]));
    for (const binding of bindingsToRestore) {
      const component = activatedByRef.get(binding.componentRef);
      if (component?.projectionId) await this.bind(component.id, binding.agentId);
    }
    return this.loadResponse(plugin);
  }

  async setSecret(pluginId: string, name: string, value: string) {
    return runSerializedTransaction(this.dataSource, () => this.setSecretInTransaction(pluginId, name, value));
  }

  private async setSecretInTransaction(pluginId: string, name: string, value: string) {
    await this.requirePlugin(pluginId);
    const required = new Set((await this.components.find({ where: { pluginId } })).flatMap((component) => component.requiredSecrets));
    if (!required.has(name)) throw new BadRequestException(`Plugin does not declare secret ${name}`);
    const existing = await this.secrets.findOne({ where: { pluginId, name } });
    const saved = await this.secrets.save(this.secrets.create({ ...(existing ?? {}), pluginId, name, value }));
    return { name: saved.name, configured: true, updatedAt: saved.updatedAt };
  }

  async deleteSecret(pluginId: string, name: string) {
    return this.runProjectionTransaction(pluginId, (touchedSkills) => this.deleteSecretInTransaction(pluginId, name, touchedSkills));
  }

  private async deleteSecretInTransaction(pluginId: string, name: string, touchedSkills: Set<string>) {
    const plugin = await this.requirePlugin(pluginId);
    const removed = await this.secrets.delete({ pluginId, name });
    if (plugin.trusted && removed.affected) {
      await this.setTrustInTransaction(pluginId, false, touchedSkills);
      plugin.trusted = false;
      plugin.status = 'review-required';
      plugin.degradedReason = `Required secret ${name} was removed`;
      await this.plugins.save(plugin);
    }
    return { success: true };
  }

  async rollback(pluginId: string, versionId: string) {
    await this.requirePlugin(pluginId);
    const version = await this.versions.findOne({ where: { id: versionId, pluginId } });
    if (!version) throw new NotFoundException('Plugin version not found');
    return this.activateVersion(pluginId, version.id);
  }

  async bind(componentId: string, agentId: string) {
    return runSerializedTransaction(this.dataSource, () => this.bindInTransaction(componentId, agentId));
  }

  private async bindInTransaction(componentId: string, agentId: string) {
    const component = await this.components.findOne({ where: { id: componentId } });
    if (!component) throw new NotFoundException('Plugin component not found');
    if (component.kind !== 'skill' && component.kind !== 'mcp')
      throw new BadRequestException(`Plugin component ${component.kind} is projected automatically and cannot be attached to an agent`);
    const plugin = await this.requirePlugin(component.pluginId);
    if (!plugin.trusted || plugin.status !== 'active' || !component.projectionId) throw new BadRequestException('Plugin component is not active and trusted');
    const agent = await this.dataSource.getRepository(AgentEntity).findOne({ where: { id: agentId as UUID } });
    if (!agent) throw new NotFoundException('Agent not found');
    if (plugin.scope === 'project' && agent.scopeProjectId !== plugin.projectId)
      throw new BadRequestException('Project plugin cannot be attached outside its project');
    const existing = await this.bindings.findOne({ where: { agentId, componentId } });
    if (existing?.active && existing.permissionId) return existing;
    const permissionRepo = this.dataSource.getRepository(ToolCallPermissionEntity);
    const kind = component.kind === 'skill' ? ToolCallPermissionKind.SKILL : ToolCallPermissionKind.MCP;
    const permission = await permissionRepo.save(
      permissionRepo.create({
        agentId,
        kind,
        skillId: component.kind === 'skill' ? component.projectionId : null,
        mcpId: component.kind === 'mcp' ? component.projectionId : null,
        toolId: null,
      }),
    );
    return this.bindings.save(
      this.bindings.create({ ...(existing ?? {}), pluginId: plugin.id, componentId, agentId, permissionId: permission.id, active: true, degradedReason: null }),
    );
  }

  async listAgentBindings(agentId: string) {
    const rows = await this.bindings.find({ where: { agentId } });
    return Promise.all(
      rows.map(async (binding) => {
        const [plugin, component] = await Promise.all([
          this.plugins.findOne({ where: { id: binding.pluginId } }),
          this.components.findOne({ where: { id: binding.componentId } }),
        ]);
        if (!plugin || !component) throw new NotFoundException('Plugin binding provenance is incomplete');
        const version = plugin.activeVersionId ? await this.versions.findOne({ where: { id: plugin.activeVersionId } }) : null;
        return {
          ...binding,
          pluginName: plugin.name,
          pluginNamespace: plugin.namespace,
          componentRef: component.componentRef,
          componentNamespace: component.namespace,
          componentKind: component.kind,
          pluginStatus: plugin.status,
          pluginVersion: version?.version ?? null,
        };
      }),
    );
  }

  async unbind(componentId: string, agentId: string) {
    return runSerializedTransaction(this.dataSource, () => this.unbindInTransaction(componentId, agentId));
  }

  private async unbindInTransaction(componentId: string, agentId: string) {
    const binding = await this.bindings.findOne({ where: { componentId, agentId } });
    if (!binding) throw new NotFoundException('Plugin component binding not found');
    if (binding.permissionId) await this.dataSource.getRepository(ToolCallPermissionEntity).delete(binding.permissionId);
    await this.bindings.remove(binding);
    return { success: true };
  }

  async remove(pluginId: string) {
    return this.runProjectionTransaction(pluginId, () => this.removeInTransaction(pluginId));
  }

  private async removeInTransaction(pluginId: string) {
    const plugin = await this.requirePlugin(pluginId);
    await this.retireProjections(pluginId, `Plugin ${plugin.name} was removed`);
    await this.dataSource.transaction(async (manager) => {
      const bindings = await manager.getRepository(PluginAgentBindingEntity).find({ where: { pluginId } });
      const permissionIds = bindings.flatMap((binding) => (binding.permissionId ? [binding.permissionId] : []));
      if (permissionIds.length) await manager.getRepository(ToolCallPermissionEntity).delete(permissionIds);
      await manager
        .getRepository(PluginAgentBindingEntity)
        .update({ pluginId }, { active: false, degradedReason: `Plugin ${plugin.name} was removed`, permissionId: null });
      await manager
        .getRepository(PluginEntity)
        .update(pluginId, { status: 'removed', trusted: false, degradedReason: 'Plugin removed; dependent agents require review' });
    });
    return { success: true };
  }

  private async runProjectionTransaction<T>(pluginId: string, work: (touchedSkills: Set<string>) => Promise<T>): Promise<T> {
    return serializeDataSourceWrite(this.dataSource, async () => {
      const plugin = await this.requirePlugin(pluginId);
      const before = (await this.components.find({ where: { pluginId } })).filter(
        (component) => component.projectionType === 'skill' && component.projectionId,
      );
      const previousByName = new Map(
        before.map((component) => [skillStorageKey({ name: component.namespace, originProjectId: plugin.projectId }), component.projectionId!]),
      );
      const touchedSkills = new Set<string>();
      try {
        return await this.dataSource.transaction(async () => {
          const result = await work(touchedSkills);
          const remaining = new Set(
            (await this.components.find({ where: { pluginId } }))
              .filter((component) => component.projectionType === 'skill' && component.projectionId)
              .map((component) => skillStorageKey({ name: component.namespace, originProjectId: plugin.projectId })),
          );
          for (const name of previousByName.keys()) {
            if (remaining.has(name)) continue;
            touchedSkills.add(name);
            await this.skillFiles?.removeSkillDirectory(name);
          }
          return result;
        });
      } catch (error) {
        // SQLite is restored before repairing managed skill directories. Version
        // changes can reuse a namespace, so restore its old files instead of deleting it.
        const failures: unknown[] = [];
        for (const name of touchedSkills) {
          try {
            const previousId = previousByName.get(name);
            if (previousId) await this.skillFiles?.syncToFilesystem(previousId);
            else await this.skillFiles?.removeSkillDirectory(name);
          } catch (cleanupError) {
            failures.push(cleanupError);
          }
        }
        if (failures.length) throw new AggregateError([error, ...failures], 'Plugin activation failed; managed skill files could not be restored');
        throw error;
      }
    });
  }

  private async retireProjections(pluginId: string, reason: string) {
    const components = await this.components.find({ where: { pluginId } });
    const projected = components.filter((component) => component.projectionId);
    for (const component of projected.filter((item) => item.projectionType === 'mcp')) {
      const id = component.projectionId as UUID;
      if (this.mcpConnection.isConnected(id)) await this.mcpConnection.disconnect(id);
    }
    await this.dataSource.transaction(async (manager) => {
      const bindingRows = await manager.getRepository(PluginAgentBindingEntity).find({ where: { pluginId, active: true } });
      const permissionIds = bindingRows.flatMap((binding) => (binding.permissionId ? [binding.permissionId] : []));
      if (permissionIds.length) await manager.getRepository(ToolCallPermissionEntity).delete(permissionIds);
      if (bindingRows.length)
        await manager.getRepository(PluginAgentBindingEntity).update({ pluginId, active: true }, { active: false, degradedReason: reason, permissionId: null });
      for (const component of projected) {
        const projectionId = component.projectionId;
        if (!projectionId) continue;
        if (component.projectionType === 'skill') await manager.getRepository(SkillEntity).delete(projectionId);
        if (component.projectionType === 'mcp') await manager.getRepository(McpEntity).delete(projectionId);
        if (component.projectionType === 'agent') await manager.getRepository(AgentEntity).delete(projectionId);
        if (component.projectionType === 'command') await manager.getRepository(CommandEntity).delete(projectionId);
        if (component.projectionType === 'trigger') await manager.getRepository(TriggerEntity).delete(projectionId);
        await manager.getRepository(PluginComponentEntity).update(component.id, { projectionId: null, projectionType: null });
      }
    });
  }

  private async suspendBindings(pluginId: string, reason: string) {
    await this.dataSource.transaction(async (manager) => {
      const rows = await manager.getRepository(PluginAgentBindingEntity).find({ where: { pluginId, active: true } });
      const permissionIds = rows.flatMap((binding) => (binding.permissionId ? [binding.permissionId] : []));
      if (permissionIds.length) await manager.getRepository(ToolCallPermissionEntity).delete(permissionIds);
      if (rows.length)
        await manager.getRepository(PluginAgentBindingEntity).update({ pluginId, active: true }, { active: false, degradedReason: reason, permissionId: null });
    });
  }

  async applySystemBehaviorPackage(packageDef: SystemBehaviorPackage, scope: PluginScope, projectId?: string | null) {
    if (!this.systemBehaviors) return;
    const targetProjectId = scope === 'project' ? (projectId ?? null) : null;
    for (const [behaviorKey, settings] of Object.entries(packageDef)) {
      if (!settings) continue;
      await this.systemBehaviors.update({
        behaviorKey: behaviorKey as SystemBehaviorKey,
        projectId: targetProjectId,
        enabled: settings.enabled,
        prompts: settings.prompts,
      });
    }
  }

  private applyScopePolicy(inspection: NativePluginInspection, scope: PluginScope) {
    if (scope === 'project') return;
    for (const component of inspection.components) {
      if (component.kind !== 'agent' && component.kind !== 'command' && component.kind !== 'hook') continue;
      component.compatibility = 'unsupported';
      component.description = `${component.name} requires project-scoped plugin import`;
      inspection.diagnostics.push({
        code: 'plugin.scope-restricted',
        severity: 'warning',
        message: `${component.kind} "${component.name}" is only imported for project-scoped plugins`,
        path: component.sourcePath,
      });
    }
  }

  private async createProjection(plugin: PluginEntity, version: PluginVersionEntity, component: PluginComponentEntity, touchedSkills: Set<string>) {
    if (component.componentRef === 'package:system-behaviors') return;
    if (component.kind === 'skill' && component.sourcePath) {
      const skillRoot = path.dirname(path.join(version.storagePath, component.sourcePath));
      const files = await this.readTextTree(skillRoot);
      touchedSkills.add(skillStorageKey({ name: component.namespace, originProjectId: plugin.projectId }));
      const [skill, error] = await this.createSkill.execute({
        name: component.namespace,
        description: component.description || `${component.name} from ${plugin.name}`,
        content: files.find((file) => file.path === 'SKILL.md')?.content,
        files,
        originProjectId: plugin.projectId,
        originCapabilityId: component.id,
      });
      if (error || !skill) throw error ?? new Error('Skill projection was not created');
      component.projectionId = skill.id;
      component.projectionType = 'skill';
      await this.components.save(component);
      return;
    }
    if (component.kind === 'agent') {
      if (!plugin.projectId) throw new BadRequestException('Agent projections require a project-scoped plugin');
      if (!this.createAgent) throw new BadRequestException('Agent projection backend is unavailable');
      const config = component.config;
      const created = await this.createAgent.execute({
        type: AgentType.INTERNAL,
        name: component.name,
        description: component.description || `${component.name} from ${plugin.name}`,
        systemPrompt: typeof config.systemPrompt === 'string' ? config.systemPrompt : null,
        scopeProjectId: plugin.projectId,
      });
      component.projectionId = created.id;
      component.projectionType = 'agent';
      await this.components.save(component);
      return;
    }
    if (component.kind === 'command') {
      if (!plugin.projectId) throw new BadRequestException('Command projections require a project-scoped plugin');
      if (!this.createCommand) throw new BadRequestException('Command projection backend is unavailable');
      const config = component.config;
      const created = await this.createCommand.execute({
        projectId: plugin.projectId,
        name: component.name,
        description: component.description || `${component.name} from ${plugin.name}`,
        inputTemplate: typeof config.inputTemplate === 'string' ? config.inputTemplate : '',
      });
      component.projectionId = created.id;
      component.projectionType = 'command';
      await this.components.save(component);
      return;
    }
    if (component.kind === 'hook') {
      if (!plugin.projectId) throw new BadRequestException('Hook projections require a project-scoped plugin');
      if (!this.createTrigger) throw new BadRequestException('Trigger projection backend is unavailable');
      const triggerType = component.config.triggerType;
      if (typeof triggerType !== 'string' || !Object.values(TriggerType).includes(triggerType as TriggerType)) {
        throw new BadRequestException(`Hook "${component.name}" has no supported Lilka trigger mapping`);
      }
      const agentId = await this.resolveHookAgentId(version.id, plugin, component);
      const created = await this.createTrigger.execute({
        projectId: plugin.projectId,
        type: triggerType as TriggerType,
        name: component.namespace,
        agentId,
        isActive: false,
        resumePrompt: typeof component.config.resumePrompt === 'string' ? component.config.resumePrompt : undefined,
      });
      component.projectionId = created.id;
      component.projectionType = 'trigger';
      await this.components.save(component);
      return;
    }
    if (component.kind === 'mcp') {
      const mcp = await this.createMcp.execute(this.mcpProjectionInput(plugin, component));
      component.projectionId = mcp.id;
      component.projectionType = 'mcp';
      await this.components.save(component);
    }
  }

  private sortComponentsForProjection(components: PluginComponentEntity[]) {
    const order: Record<string, number> = { agent: 0, command: 1, skill: 2, mcp: 3, hook: 4 };
    return [...components].sort((left, right) => (order[left.kind] ?? 99) - (order[right.kind] ?? 99));
  }

  private async resolveHookAgentId(versionId: string, plugin: PluginEntity, _hookComponent: PluginComponentEntity): Promise<string> {
    const versionComponents = await this.components.find({ where: { versionId } });
    const projectedAgent = versionComponents.find((component) => component.kind === 'agent' && component.projectionId);
    if (projectedAgent?.projectionId) return projectedAgent.projectionId;
    const projectedHook = versionComponents.find((component) => component.kind === 'hook' && component.projectionType === 'trigger' && component.projectionId);
    if (projectedHook?.projectionId) {
      const trigger = await this.dataSource.getRepository(TriggerEntity).findOne({ where: { id: projectedHook.projectionId as UUID } });
      if (trigger?.agentId) return trigger.agentId;
    }
    if (!this.createAgent) throw new BadRequestException('Hook projection requires an agent backend');
    const runnerName = `${plugin.name} Hook Runner`;
    const existing = await this.dataSource.getRepository(AgentEntity).findOne({
      where: { name: runnerName, scopeProjectId: plugin.projectId as UUID },
    });
    if (existing) return existing.id;
    const created = await this.createAgent.execute({
      type: AgentType.INTERNAL,
      name: runnerName,
      description: `Executes mapped hooks imported from ${plugin.name}`,
      systemPrompt: `Execute mapped plugin hooks for ${plugin.name}.`,
      scopeProjectId: plugin.projectId ?? undefined,
    });
    return created.id;
  }

  private mcpProjectionInput(plugin: PluginEntity, component: PluginComponentEntity): DeepPartial<McpEntity> {
    const config = component.config;
    return {
      name: component.namespace,
      transport: config.transport === 'http' ? McpTransport.STREAMABLE_HTTP : McpTransport.STDIO,
      command: typeof config.command === 'string' ? config.command : undefined,
      args: Array.isArray(config.args) ? config.args.filter((item): item is string => typeof item === 'string') : undefined,
      url: typeof config.url === 'string' ? config.url : undefined,
      envData: this.safeEnv(config.env),
      originProjectId: plugin.projectId,
      originCapabilityId: component.id,
    };
  }

  private async validateProjectionInputs(plugin: PluginEntity, components: PluginComponentEntity[]): Promise<void> {
    // Validate all connection policies before projecting any executable resource.
    for (const component of components.filter((item) => item.kind === 'mcp' && item.compatibility === 'supported')) {
      await this.createMcp.validateConfig(this.mcpProjectionInput(plugin, component));
    }
  }

  private async readTextTree(root: string) {
    const files: Array<{ path: string; content: string }> = [];
    const walk = async (current: string) => {
      for (const entry of await fs.readdir(current, { withFileTypes: true })) {
        const absolute = path.join(current, entry.name);
        if (entry.isDirectory()) await walk(absolute);
        else if (entry.isFile()) {
          const data = await fs.readFile(absolute);
          if (!data.includes(0) && data.byteLength <= 512_000)
            files.push({ path: path.relative(root, absolute).replaceAll(path.sep, '/'), content: data.toString('utf8') });
        }
      }
    };
    await walk(root);
    return files;
  }
  private safeEnv(value: unknown): Record<string, string> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => typeof item === 'string')
        .map(([key, item]) => [key, String(item).replace(/^(?!\$\{[A-Z][A-Z0-9_]*\}$).+$/, '')]),
    );
  }
  private async requirePlugin(id: string) {
    const plugin = await this.plugins.findOne({ where: { id } });
    if (!plugin || plugin.status === 'removed') throw new NotFoundException('Plugin not found');
    return plugin;
  }
  private async requireActiveVersion(plugin: PluginEntity) {
    if (!plugin.activeVersionId) throw new BadRequestException('Plugin has no active version');
    const version = await this.versions.findOne({ where: { id: plugin.activeVersionId } });
    if (!version) throw new NotFoundException('Plugin version not found');
    return version;
  }
  private async loadResponse(plugin: PluginEntity) {
    const version = await this.requireActiveVersion(plugin);
    const components = await this.components.find({ where: { versionId: version.id } });
    return this.toResponse(plugin, version, components);
  }
  private async toResponse(plugin: PluginEntity, version: PluginVersionEntity, components: PluginComponentEntity[]) {
    const secretRows = await this.secrets.find({ where: { pluginId: plugin.id } });
    const status = new Map(secretRows.map((secret) => [secret.name, secret.updatedAt]));
    const required = [...new Set(components.flatMap((component) => component.requiredSecrets))].sort();
    return {
      ...plugin,
      version: version.version,
      digest: version.digest,
      provenance: version.provenance,
      license: version.license,
      diagnostics: version.diagnostics,
      components: components.map((component) => ({
        id: component.id,
        ref: component.componentRef,
        namespace: component.namespace,
        kind: component.kind,
        name: component.name,
        description: component.description,
        sourcePath: component.sourcePath,
        compatibility: component.compatibility,
        config: component.config,
        requiredSecrets: component.requiredSecrets,
        projectionId: component.projectionId,
        projectionType: component.projectionType,
      })),
      secrets: required.map((name) => ({ name, configured: status.has(name), updatedAt: status.get(name) ?? null })),
    };
  }
  private slug(value: string) {
    return (
      value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 100) || 'plugin'
    );
  }
}
