import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { encryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import {
  CustomToolApprovalEntity,
  CustomToolExecutionTraceEntity,
  CustomToolMcpBindingEntity,
  CustomToolPackEntity,
  CustomToolRevisionEntity,
  CustomToolSecretEntity,
} from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';
import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { type ToolArtifactV1, ToolArtifactV1Schema, type ToolPackArtifactV1, ToolPackArtifactV1Schema } from '@/server/shared/schemas/custom-tool.schema';

const PROTECTED_TOOL_STATUSES = new Set<ToolEntity['status']>(['suspended', 'incompatible', 'entitlement-required', 'update-available']);

@Injectable()
export class CustomToolCatalogService {
  constructor(
    @InjectRepository(ToolEntity) private readonly tools: Repository<ToolEntity>,
    @InjectRepository(ToolGroupEntity) private readonly groups: Repository<ToolGroupEntity>,
    @InjectRepository(CustomToolPackEntity) private readonly packs: Repository<CustomToolPackEntity>,
    @InjectRepository(CustomToolRevisionEntity) private readonly revisions: Repository<CustomToolRevisionEntity>,
    @InjectRepository(CustomToolSecretEntity) private readonly secrets: Repository<CustomToolSecretEntity>,
    @InjectRepository(CustomToolMcpBindingEntity) private readonly bindings: Repository<CustomToolMcpBindingEntity>,
    @InjectRepository(CustomToolApprovalEntity) private readonly approvals: Repository<CustomToolApprovalEntity>,
    @InjectRepository(CustomToolExecutionTraceEntity) private readonly traces: Repository<CustomToolExecutionTraceEntity>,
    @InjectRepository(ToolCallPermissionEntity) private readonly permissions: Repository<ToolCallPermissionEntity>,
  ) {}

  private write<T>(operation: (service: CustomToolCatalogService) => Promise<T>): Promise<T> {
    return runSerializedManagerTransaction(this.tools.manager, (manager) => operation(this.scoped(manager)));
  }

  private scoped(manager: EntityManager): CustomToolCatalogService {
    // Transaction-scoped copy built from the transactional EntityManager's repositories; not DI-resolvable.
    // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
    return new CustomToolCatalogService(
      manager.getRepository(this.tools.target),
      manager.getRepository(this.groups.target),
      manager.getRepository(this.packs.target),
      manager.getRepository(this.revisions.target),
      manager.getRepository(this.secrets.target),
      manager.getRepository(this.bindings.target),
      manager.getRepository(this.approvals.target),
      manager.getRepository(this.traces.target),
      manager.getRepository(this.permissions.target),
    );
  }

  async saveTool(projectId: string, raw: unknown, approve = false): Promise<ToolEntity> {
    return this.write((service) => service.saveToolWithin(projectId, raw, approve));
  }

  async savePack(projectId: string, raw: unknown): Promise<CustomToolPackEntity> {
    return this.write((service) => service.savePackWithin(projectId, raw));
  }

  async setSecret(projectId: string, toolRef: string, name: string, value: string): Promise<void> {
    return this.write((service) => service.setSecretWithin(projectId, toolRef, name, value));
  }

  async removeSecret(projectId: string, toolRef: string, name: string): Promise<void> {
    return this.write((service) => service.removeSecretWithin(projectId, toolRef, name));
  }

  async bindMcp(projectId: string, toolRef: string, requirementRef: string, mcpId: string): Promise<void> {
    return this.write((service) => service.bindMcpWithin(projectId, toolRef, requirementRef, mcpId));
  }

  async approve(projectId: string, toolRef: string): Promise<ToolEntity> {
    return this.write((service) => service.approveWithin(projectId, toolRef));
  }

  async setEnabled(projectId: string, toolRef: string, enabled: boolean): Promise<ToolEntity> {
    return this.write((service) => service.setEnabledWithin(projectId, toolRef, enabled));
  }

  async applyRevocations(
    revocations: Array<{
      listingVersionId: string;
      artifactRef: string;
      version: string;
      digest: string;
      reason: string;
    }>,
  ): Promise<{ suspended: number }> {
    return this.write((service) => service.applyRevocationsWithin(revocations));
  }

  async list(projectId: string): Promise<{ tools: ToolEntity[]; packs: CustomToolPackEntity[] }> {
    return {
      tools: await this.tools.find({
        where: { projectId, kind: 'custom' },
        relations: ['group'],
        order: { name: 'ASC' },
      }),
      packs: await this.packs.find({
        where: { projectId },
        order: { name: 'ASC' },
      }),
    };
  }

  private async saveToolWithin(projectId: string, raw: unknown, approve = false, ownerPackRef?: string): Promise<ToolEntity> {
    this.assertWritesEnabled();
    const artifact = ToolArtifactV1Schema.parse(raw);
    await this.assertAvailable(projectId, artifact);
    const digest = customToolDigest(artifact);
    const current = await this.tools.findOne({
      where: { projectId, ref: artifact.ref },
      relations: ['group'],
    });
    if (
      current &&
      artifact.source.type === 'marketplace' &&
      (current.origin?.type !== 'marketplace' || current.origin.catalog !== artifact.source.catalog || current.origin.listingId !== artifact.source.listingId)
    ) {
      // A pack may reuse an identical standalone tool without taking ownership of it.
      if (current.version === artifact.version && current.digest === customToolDigest({ ...artifact, source: current.origin })) {
        if (!ownerPackRef && current.packRef) {
          current.packRef = null;
          await this.tools.save(current);
        }
        return current;
      }
      throw new ConflictException('This tool reference belongs to another source. Choose a different reference; existing tools are preserved.');
    }
    if (current?.version === artifact.version && current.digest !== digest) throw new ConflictException('A custom tool version is immutable');
    const sameRevision = current?.version === artifact.version && current.digest === digest;
    const group = await this.groups.findOneBy({ slug: 'custom_tools' });
    const preserveStatus = current?.status === 'disabled' || (sameRevision && (!approve || PROTECTED_TOOL_STATUSES.has(current.status)));
    const status = preserveStatus ? current!.status : this.status(artifact, approve);
    const saved = await this.tools.save(
      this.tools.create({
        ...(current ?? {}),
        name: artifact.runtimeName,
        displayName: artifact.name,
        runtimeName: artifact.runtimeName,
        description: artifact.description,
        source: artifact.source.type === 'local' ? 'custom' : 'marketplace',
        parametersSchema: artifact.inputSchema,
        outputSchema: artifact.outputSchema,
        groupId: group?.id ?? null,
        group: group ?? null,
        kind: 'custom',
        projectId,
        ref: artifact.ref,
        executor: artifact.executor,
        permissionManifest: artifact.permissions,
        compatibility: artifact.compatibility,
        version: artifact.version,
        digest,
        status,
        origin: artifact.source,
      }),
    );
    const revision = await this.revisions.findOneBy({
      projectId,
      toolRef: artifact.ref,
      version: artifact.version,
      digest,
    });
    if (!revision) {
      await this.revisions.save(
        this.revisions.create({
          projectId,
          toolRef: artifact.ref,
          version: artifact.version,
          digest,
          artifact: artifact as unknown as Record<string, unknown>,
        }),
      );
    }
    if (approve) {
      await this.approvals.upsert(
        {
          projectId,
          toolRef: artifact.ref,
          version: artifact.version,
          digest,
          permissions: artifact.permissions,
        },
        ['projectId', 'toolRef', 'version', 'digest'],
      );
    }
    if (saved.status === 'configuration-required') saved.status = await this.refreshStatus(saved);
    return saved;
  }

  private async savePackWithin(projectId: string, raw: unknown): Promise<CustomToolPackEntity> {
    this.assertWritesEnabled();
    const artifact = ToolPackArtifactV1Schema.parse(raw);
    const digest = customToolDigest(artifact);
    const current = await this.packs.findOneBy({
      projectId,
      ref: artifact.ref,
    });
    const incomingOrigin = artifact.tools[0]?.source;
    if (
      current &&
      incomingOrigin?.type === 'marketplace' &&
      (current.origin?.type !== 'marketplace' || current.origin.catalog !== incomingOrigin.catalog || current.origin.listingId !== incomingOrigin.listingId)
    ) {
      throw new ConflictException('This tool pack reference belongs to another source. Choose a different reference; existing packs are preserved.');
    }
    if (current?.version === artifact.version && current.digest !== digest) throw new ConflictException('A custom tool pack version is immutable');
    const members: ToolEntity[] = [];
    for (const tool of artifact.tools) {
      const previous = await this.tools.findOneBy({ projectId, ref: tool.ref });
      const saved = await this.saveToolWithin(projectId, { ...tool, permissions: this.mergePermissions(artifact, tool) }, false, artifact.ref);
      if (!previous) await this.tools.update({ projectId, ref: tool.ref }, { packRef: artifact.ref });
      members.push(saved);
    }
    return this.packs.save(
      this.packs.create({
        ...(current ?? {}),
        projectId,
        ref: artifact.ref,
        name: artifact.name,
        description: artifact.description,
        version: artifact.version,
        digest,
        artifact,
        status: members.some((tool) => tool.status === 'configuration-required')
          ? 'configuration-required'
          : members.some((tool) => tool.status !== 'ready')
            ? 'review-required'
            : 'ready',
        origin: artifact.tools[0]?.source ?? null,
      }),
    );
  }

  private async setSecretWithin(projectId: string, toolRef: string, name: string, value: string): Promise<void> {
    const tool = await this.requireTool(projectId, toolRef);
    if (!tool.permissionManifest?.secrets.includes(name)) throw new BadRequestException(`Tool does not declare secret ${name}`);
    const existing = await this.secrets.findOneBy({ projectId, toolRef, name });
    await this.secrets.save(
      this.secrets.create({
        ...(existing ?? {}),
        projectId,
        toolRef,
        name,
        encryptedValue: encryptToken(value),
      }),
    );
    await this.refreshStatus(tool);
  }

  private async removeSecretWithin(projectId: string, toolRef: string, name: string): Promise<void> {
    await this.secrets.delete({ projectId, toolRef, name });
    await this.refreshStatus(await this.requireTool(projectId, toolRef));
  }

  private async bindMcpWithin(projectId: string, toolRef: string, requirementRef: string, mcpId: string): Promise<void> {
    const tool = await this.requireTool(projectId, toolRef);
    if (tool.executor?.type !== 'mcp' || tool.executor.serverRequirementRef !== requirementRef) throw new BadRequestException('Unknown MCP requirement');
    const existing = await this.bindings.findOneBy({
      projectId,
      toolRef,
      requirementRef,
    });
    await this.bindings.save(
      this.bindings.create({
        ...(existing ?? {}),
        projectId,
        toolRef,
        requirementRef,
        mcpId,
      }),
    );
    await this.refreshStatus(tool);
  }

  async remove(projectId: string, toolRef: string, force = false): Promise<void> {
    const removed = await this.write((service) => service.removeSelectionWithin(projectId, toolRef, null, force));
    if (force)
      console.info(
        JSON.stringify({
          event: 'custom_tool_forced_removal',
          projectId,
          requestedToolRef: toolRef,
          removedToolRefs: removed,
        }),
      );
  }

  async secretStatus(projectId: string, toolRef: string): Promise<Array<{ name: string; configured: boolean }>> {
    const tool = await this.requireTool(projectId, toolRef);
    const configured = new Set((await this.secrets.find({ where: { projectId, toolRef } })).map((secret) => secret.name));
    return (tool.permissionManifest?.secrets ?? []).map((name) => ({
      name,
      configured: configured.has(name),
    }));
  }

  listRevisions(projectId: string, toolRef: string) {
    return this.revisions.find({
      where: { projectId, toolRef },
      order: { createdAt: 'DESC' },
    });
  }

  async dependencies(projectId: string, toolRef: string) {
    const tool = await this.requireTool(projectId, toolRef);
    const grants = await this.permissions.find({
      where: { toolId: tool.id as never },
      select: { agentId: true },
    });
    const grantedPermissions = grants.length;
    const grantedAgents = [...new Set(grants.map((grant) => grant.agentId))];
    const tools = await this.tools.find({
      where: { projectId, kind: 'custom' },
    });
    const dependentTools = tools
      .filter((candidate) => candidate.executor?.type === 'composition' && candidate.executor.nodes.some((node) => node.toolRef === toolRef))
      .map((candidate) => ({
        ref: candidate.ref,
        name: candidate.displayName ?? candidate.name,
      }));
    const dependentPacks = (await this.packs.find({ where: { projectId } }))
      .filter((pack) => pack.artifact?.tools.some((candidate) => candidate.ref === toolRef))
      .map((pack) => ({ ref: pack.ref, name: pack.name }));
    return {
      grantedPermissions,
      grantedAgents,
      dependentTools,
      dependentPacks,
    };
  }

  async packDependencies(projectId: string, packRef: string) {
    const pack = await this.packs.findOne({
      where: { projectId, ref: packRef },
    });
    if (!pack) throw new NotFoundException(`Custom tool pack not found: ${packRef}`);
    const declared = new Set(pack.artifact?.tools.map((tool) => tool.ref) ?? []);
    const members = (await this.tools.find({ where: { projectId, kind: 'custom' } })).filter(
      (tool) => tool.packRef === packRef || declared.has(tool.ref ?? ''),
    );
    const memberRefs = new Set(members.map((tool) => tool.ref));
    const tools = await Promise.all(
      members.map(async (tool) => {
        const dependencies = await this.dependencies(projectId, tool.ref!);
        return {
          ref: tool.ref!,
          name: tool.displayName ?? tool.name,
          ...dependencies,
          dependentTools: dependencies.dependentTools.filter((other) => !memberRefs.has(other.ref)),
          dependentPacks: dependencies.dependentPacks.filter((other) => other.ref !== packRef),
        };
      }),
    );
    return { name: pack.name, tools };
  }

  private async approveWithin(projectId: string, toolRef: string): Promise<ToolEntity> {
    const tool = await this.requireTool(projectId, toolRef);
    if (!tool.version || !tool.digest || !tool.permissionManifest) throw new BadRequestException('Tool revision is incomplete');
    await this.approvals.upsert(
      {
        projectId,
        toolRef,
        version: tool.version,
        digest: tool.digest,
        permissions: tool.permissionManifest,
      },
      ['projectId', 'toolRef', 'version', 'digest'],
    );
    await this.refreshStatus(tool);
    return this.requireTool(projectId, toolRef);
  }

  private async setEnabledWithin(projectId: string, toolRef: string, enabled: boolean): Promise<ToolEntity> {
    const tool = await this.requireTool(projectId, toolRef);
    if (PROTECTED_TOOL_STATUSES.has(tool.status)) return tool;
    if (!enabled) await this.tools.update(tool.id, { status: 'disabled' });
    else await this.refreshStatus(tool, { enable: true });
    return this.requireTool(projectId, toolRef);
  }

  private async applyRevocationsWithin(
    revocations: Array<{
      listingVersionId: string;
      artifactRef: string;
      version: string;
      digest: string;
      reason: string;
    }>,
  ): Promise<{ suspended: number }> {
    if (!revocations.length) return { suspended: 0 };
    const byDigest = new Map(revocations.map((item) => [item.digest, item]));
    const marketplaceTools = await this.tools.find({
      where: { kind: 'custom', source: 'marketplace' },
    });
    let suspended = 0;
    for (const tool of marketplaceTools) {
      const revoked = tool.digest ? byDigest.get(tool.digest) : undefined;
      if (!revoked || tool.ref !== revoked.artifactRef || tool.version !== revoked.version) continue;
      await this.tools.update(tool.id, { status: 'suspended' });
      suspended += 1;
    }
    return { suspended };
  }

  async removePack(projectId: string, packRef: string, force = false): Promise<void> {
    const removed = await this.write((service) => service.removeSelectionWithin(projectId, null, packRef, force));
    if (force)
      console.info(
        JSON.stringify({
          event: 'custom_tool_pack_forced_removal',
          projectId,
          requestedPackRef: packRef,
          removedToolRefs: removed,
        }),
      );
  }

  private async removeSelectionWithin(projectId: string, toolRef: string | null, packRef: string | null, force: boolean): Promise<string[]> {
    const allTools = await this.tools.find({
      where: { projectId, kind: 'custom' },
    });
    const allPacks = await this.packs.find({ where: { projectId } });
    const pack = packRef ? allPacks.find((item) => item.ref === packRef) : null;
    if (packRef && !pack) throw new NotFoundException(`Custom tool pack not found: ${packRef}`);
    if (toolRef && !allTools.some((item) => item.ref === toolRef)) throw new NotFoundException(`Custom tool not found: ${toolRef}`);
    const sharedRefs = new Set(allPacks.filter((item) => item.ref !== packRef).flatMap((item) => item.artifact?.tools.map((member) => member.ref) ?? []));
    const belongsToPackOrigin = (item: ToolEntity) => {
      if (pack?.origin?.type !== 'marketplace') return true;
      return item.origin?.type === 'marketplace' && item.origin.catalog === pack.origin.catalog && item.origin.listingId === pack.origin.listingId;
    };
    const planned = new Set(
      allTools
        .filter((item) => (packRef ? item.packRef === packRef && belongsToPackOrigin(item) && !sharedRefs.has(item.ref ?? '') : item.ref === toolRef))
        .flatMap((item) => (item.ref ? [item.ref] : [])),
    );
    let dependentTools: ToolEntity[];
    do {
      dependentTools = allTools.filter(
        (item) => item.ref && !planned.has(item.ref) && item.executor?.type === 'composition' && item.executor.nodes.some((node) => planned.has(node.toolRef)),
      );
      if (!force) break;
      for (const item of dependentTools) planned.add(item.ref!);
    } while (dependentTools.length);
    const dependentPacks = allPacks.filter((item) => item.ref !== packRef && item.artifact?.tools.some((member) => planned.has(member.ref)));
    if (dependentPacks.length)
      throw new ConflictException(
        `Esta tool pertence a um pack (${dependentPacks.map((item) => item.name).join(', ')}). Remova o pack para excluir seus membros.`,
      );
    const selected = allTools.filter((item) => item.ref && planned.has(item.ref));
    const granted = (await Promise.all(selected.map((item) => this.permissions.count({ where: { toolId: item.id as never } })))).reduce(
      (sum, count) => sum + count,
      0,
    );
    if (!force && (granted || dependentTools.length)) {
      if (pack)
        throw new ConflictException(
          `Não é possível excluir o pack "${pack.name}": há tools associadas a ${granted} agente(s) ou usadas por ${dependentTools.length} outra(s) tool(s). Desassocie as permissões e remova as dependências antes de excluir.`,
        );
      throw new ConflictException(
        `Esta tool está associada a ${granted} agente(s) e é usada por ${dependentTools.length} outra(s) tool(s). Desassocie as permissões e remova as dependências antes de excluir.`,
      );
    }
    // The complete set is validated before any mutation. Internal edges do
    // not block a pack; each member is deleted once in this transaction.
    for (const item of selected) {
      const ref = item.ref!;
      await this.permissions.delete({ toolId: item.id as never });
      await this.bindings.delete({ projectId, toolRef: ref });
      await this.secrets.delete({ projectId, toolRef: ref });
      await this.approvals.delete({ projectId, toolRef: ref });
      await this.revisions.delete({ projectId, toolRef: ref });
      await this.traces.delete({ projectId, toolRef: ref });
      await this.tools.delete({ id: item.id, projectId });
    }
    if (pack) {
      await this.tools.update({ projectId, packRef: pack.ref }, { packRef: null });
      await this.packs.delete({ id: pack.id, projectId });
    }
    return [...planned];
  }

  private async assertAvailable(projectId: string, artifact: ToolArtifactV1): Promise<void> {
    const builtin = await this.tools.findOne({
      where: { name: artifact.runtimeName, kind: 'builtin' },
    });
    if (builtin) throw new ConflictException(`Runtime name conflicts with built-in tool: ${artifact.runtimeName}`);
    const collision = await this.tools.findOne({
      where: { projectId, runtimeName: artifact.runtimeName },
    });
    if (collision && collision.ref !== artifact.ref) throw new ConflictException(`Runtime name is already used in this project: ${artifact.runtimeName}`);
    if (artifact.executor.type === 'composition') {
      const refs = new Set((await this.tools.find({ where: { projectId, kind: 'custom' } })).map((tool) => tool.ref));
      refs.add(artifact.ref);
      const missing = artifact.executor.nodes.map((node) => node.toolRef).filter((ref) => !refs.has(ref));
      if (missing.length) throw new BadRequestException(`Composition references unknown project tools: ${[...new Set(missing)].join(', ')}`);
    }
  }

  private status(artifact: ToolArtifactV1, approved = false): ToolEntity['status'] {
    if (!artifact.compatibility.platforms.includes(process.platform as never)) return 'incompatible';
    if (artifact.permissions.secrets.length || artifact.executor.type === 'mcp') return 'configuration-required';
    return approved ? 'ready' : 'review-required';
  }

  private async refreshStatus(tool: ToolEntity, options: { enable?: boolean } = {}): Promise<ToolEntity['status']> {
    if (!tool.projectId || !tool.ref) return tool.status;
    if (PROTECTED_TOOL_STATUSES.has(tool.status) || (tool.status === 'disabled' && !options.enable)) return tool.status;
    const configuredSecrets = new Set(
      (
        await this.secrets.find({
          where: { projectId: tool.projectId, toolRef: tool.ref },
        })
      ).map((secret) => secret.name),
    );
    const secretsReady = (tool.permissionManifest?.secrets ?? []).every((name) => configuredSecrets.has(name));
    const mcpReady =
      tool.executor?.type !== 'mcp' ||
      Boolean(
        await this.bindings.findOneBy({
          projectId: tool.projectId,
          toolRef: tool.ref,
          requirementRef: tool.executor.serverRequirementRef,
        }),
      );
    const approved = Boolean(
      tool.version &&
        tool.digest &&
        (await this.approvals.findOneBy({
          projectId: tool.projectId,
          toolRef: tool.ref,
          version: tool.version,
          digest: tool.digest,
        })),
    );
    const status = secretsReady && mcpReady ? (approved ? 'ready' : 'review-required') : 'configuration-required';
    await this.tools.update(tool.id, { status });
    return status;
  }

  private requireTool(projectId: string, ref: string): Promise<ToolEntity> {
    return this.tools.findOneBy({ projectId, ref }).then((tool) => {
      if (!tool) throw new NotFoundException(`Custom tool not found: ${ref}`);
      return tool;
    });
  }

  private mergePermissions(pack: ToolPackArtifactV1, tool: ToolArtifactV1): ToolArtifactV1['permissions'] {
    return {
      network: {
        hosts: [...new Set([...pack.permissions.network.hosts, ...tool.permissions.network.hosts])],
        protocols: [...new Set([...pack.permissions.network.protocols, ...tool.permissions.network.protocols])],
        methods: [...new Set([...pack.permissions.network.methods, ...tool.permissions.network.methods])],
        allowRedirects: pack.permissions.network.allowRedirects || tool.permissions.network.allowRedirects,
        allowPrivate: pack.permissions.network.allowPrivate || tool.permissions.network.allowPrivate,
      },
      filesystem:
        pack.permissions.filesystem === 'write' || tool.permissions.filesystem === 'write'
          ? 'write'
          : pack.permissions.filesystem === 'read' || tool.permissions.filesystem === 'read'
            ? 'read'
            : 'none',
      subprocess: pack.permissions.subprocess || tool.permissions.subprocess,
      secrets: [...new Set([...pack.permissions.secrets, ...tool.permissions.secrets])],
      limits: {
        timeoutMs: Math.min(pack.permissions.limits.timeoutMs, tool.permissions.limits.timeoutMs),
        memoryMiB: Math.min(pack.permissions.limits.memoryMiB, tool.permissions.limits.memoryMiB),
        maxInputBytes: Math.min(pack.permissions.limits.maxInputBytes, tool.permissions.limits.maxInputBytes),
        maxOutputBytes: Math.min(pack.permissions.limits.maxOutputBytes, tool.permissions.limits.maxOutputBytes),
        maxConcurrency: Math.min(pack.permissions.limits.maxConcurrency, tool.permissions.limits.maxConcurrency),
      },
    };
  }

  private assertWritesEnabled(): void {
    if (process.env.LILKA_CUSTOM_TOOLS_WRITE_ENABLED === 'false')
      throw new BadRequestException('Custom tool creation and publication are disabled by feature flag');
  }
}
