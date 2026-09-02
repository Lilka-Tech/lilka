import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { encryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import { type ToolArtifactV1, ToolArtifactV1Schema, type ToolPackArtifactV1, ToolPackArtifactV1Schema } from '@/server/shared/schemas/custom-tool.schema';
import {
  CustomToolApprovalEntity,
  CustomToolExecutionTraceEntity,
  CustomToolMcpBindingEntity,
  CustomToolPackEntity,
  CustomToolRevisionEntity,
  CustomToolSecretEntity,
} from '../entities/custom-tool-support.entities';
import { ToolEntity } from '../entities/tool.entity';
import { ToolGroupEntity } from '../entities/tool-group.entity';

@Injectable()
export class CustomToolCatalogService {
  private readonly removingPacks = new Set<string>();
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

  async saveTool(projectId: string, raw: unknown, approve = false): Promise<ToolEntity> {
    this.assertWritesEnabled();
    const artifact = ToolArtifactV1Schema.parse(raw);
    await this.assertAvailable(projectId, artifact);
    const digest = customToolDigest(artifact);
    const current = await this.tools.findOne({
      where: { projectId, ref: artifact.ref },
      relations: ['group'],
    });
    if (current?.version === artifact.version && current.digest !== digest) throw new ConflictException('A custom tool version is immutable');
    const group = await this.groups.findOneBy({ slug: 'custom_tools' });
    const status = this.status(artifact, approve);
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
    await this.revisions.save(
      this.revisions.create({
        projectId,
        toolRef: artifact.ref,
        version: artifact.version,
        digest,
        artifact: artifact as unknown as Record<string, unknown>,
      }),
    );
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
    return saved;
  }

  async savePack(projectId: string, raw: unknown): Promise<CustomToolPackEntity> {
    this.assertWritesEnabled();
    const artifact = ToolPackArtifactV1Schema.parse(raw);
    const digest = customToolDigest(artifact);
    const current = await this.packs.findOneBy({
      projectId,
      ref: artifact.ref,
    });
    if (current?.version === artifact.version && current.digest !== digest) throw new ConflictException('A custom tool pack version is immutable');
    for (const tool of artifact.tools) {
      await this.saveTool(projectId, { ...tool, permissions: this.mergePermissions(artifact, tool) }, false);
      await this.tools.update({ projectId, ref: tool.ref }, { packRef: artifact.ref });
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
        status: artifact.tools.some((tool) => this.status(tool) !== 'ready') ? 'configuration-required' : 'ready',
        origin: artifact.tools[0]?.source ?? null,
      }),
    );
  }

  async setSecret(projectId: string, toolRef: string, name: string, value: string): Promise<void> {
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

  async removeSecret(projectId: string, toolRef: string, name: string): Promise<void> {
    await this.secrets.delete({ projectId, toolRef, name });
    await this.refreshStatus(await this.requireTool(projectId, toolRef));
  }

  async bindMcp(projectId: string, toolRef: string, requirementRef: string, mcpId: string): Promise<void> {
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
    const tool = await this.requireTool(projectId, toolRef);
    const granted = await this.permissions.count({
      where: { toolId: tool.id as never },
    });
    const dependents = (await this.tools.find({ where: { projectId, kind: 'custom' } })).filter(
      (candidate) => candidate.executor?.type === 'composition' && candidate.executor.nodes.some((node) => node.toolRef === toolRef),
    );
    const dependentPacks = (await this.packs.find({ where: { projectId } })).filter((pack) => pack.artifact?.tools.some((item) => item.ref === toolRef));
    if (dependentPacks.some((pack) => !this.removingPacks.has(pack.ref)))
      throw new ConflictException({
        code: 'TOOL_BELONGS_TO_PACK',
        dependentPacks: dependentPacks.map((item) => item.ref),
      });
    if (!force && (granted || dependents.length))
      throw new ConflictException({
        grantedPermissions: granted,
        dependentTools: dependents.map((item) => item.ref),
      });
    if (force) {
      for (const dependent of dependents) if (dependent.ref) await this.remove(projectId, dependent.ref, true);
    }
    await this.permissions.delete({ toolId: tool.id as never });
    await this.bindings.delete({ projectId, toolRef });
    await this.secrets.delete({ projectId, toolRef });
    await this.approvals.delete({ projectId, toolRef });
    await this.revisions.delete({ projectId, toolRef });
    await this.traces.delete({ projectId, toolRef });
    await this.tools.delete(tool.id);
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
    const grantedPermissions = await this.permissions.count({
      where: { toolId: tool.id as never },
    });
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
    return { grantedPermissions, dependentTools, dependentPacks };
  }

  async approve(projectId: string, toolRef: string): Promise<ToolEntity> {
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

  async setEnabled(projectId: string, toolRef: string, enabled: boolean): Promise<ToolEntity> {
    const tool = await this.requireTool(projectId, toolRef);
    if (!enabled) await this.tools.update(tool.id, { status: 'disabled' });
    else await this.refreshStatus(tool);
    return this.requireTool(projectId, toolRef);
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
    const pack = await this.packs.findOneBy({ projectId, ref: packRef });
    if (!pack) throw new NotFoundException(`Custom tool pack not found: ${packRef}`);
    const packTools = await this.tools.find({ where: { projectId, packRef } });
    if (!force) {
      const blockers = await Promise.all(packTools.map((tool) => this.dependencies(projectId, tool.ref ?? '')));
      if (blockers.some((item) => item.grantedPermissions || item.dependentTools.length))
        throw new ConflictException({
          code: 'TOOL_PACK_HAS_DEPENDENCIES',
          blockers,
        });
    }
    this.removingPacks.add(packRef);
    try {
      for (const tool of packTools) await this.remove(projectId, tool.ref ?? '', true);
      await this.packs.delete(pack.id);
    } finally {
      this.removingPacks.delete(packRef);
    }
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

  private async refreshStatus(tool: ToolEntity): Promise<void> {
    if (!tool.projectId || !tool.ref) return;
    if (tool.status === 'suspended' || tool.status === 'incompatible') return;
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
    await this.tools.update(tool.id, {
      status: secretsReady && mcpReady ? (approved ? 'ready' : 'review-required') : 'configuration-required',
    });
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
