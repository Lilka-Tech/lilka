import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { UpdateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/update-memory.use-case';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import { parseHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import {
  type ProjectSnapshot,
  type ProjectSnapshotV1,
  ProjectSnapshotV1Schema,
  type ProjectSnapshotV2,
  ProjectSnapshotV2Schema,
} from '@/server/shared/schemas/project-snapshot.schema';
import type { MessageContentPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';

@Injectable()
export class ApplyProjectSnapshotUseCase {
  constructor(
    @InjectPinoLogger(ApplyProjectSnapshotUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agentRepository: AgentRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly memoryRepository: MemoryRepository,
    private readonly conversationRepository: ConversationRepository,
    private readonly createMemoryUseCase: CreateMemoryUseCase,
    private readonly updateMemoryUseCase: UpdateMemoryUseCase,
    private readonly harnessRefResolver: HarnessRefResolverService,
    @InjectRepository(MessageEntity)
    private readonly messageRepository: Repository<MessageEntity>,
    private readonly providersRepository: ProvidersRepository,
    private readonly modelsRepository: ModelsRepository,
    private readonly mcpRepository: McpRepository,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(projectId: string, snapshotInput: ProjectSnapshot): Promise<ProjectEntity> {
    this.logger.info(`Applying project snapshot for ${projectId}`);

    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new NotFoundException(`Project not found: ${projectId}`);
    }

    await this.projectRepository.update(projectId, { lastSyncStatus: ProjectSyncStatus.SYNCING, lastSyncError: null });

    try {
      // Detect version and parse
      const isV2 = (snapshotInput as Record<string, unknown>).schemaVersion === 2;
      const snapshot = isV2 ? ProjectSnapshotV2Schema.parse(snapshotInput) : ProjectSnapshotV1Schema.parse(snapshotInput);

      // --- V2: Apply resources ---
      const refToLocalId = new Map<string, string>();

      if (isV2) {
        const v2 = snapshot as ProjectSnapshotV2;
        await this.applyProviders(v2, refToLocalId);
        await this.applyModels(v2, refToLocalId);
        await this.applyMcps(v2, refToLocalId, projectId);
        await this.applySkills(v2, refToLocalId, projectId);
      }
      const linkedAgentIds: string[] = [];
      for (const agentSnapshot of snapshot.harness.agents) {
        const localId = await this.resolveAgent(projectId, agentSnapshot.ref, agentSnapshot.name);
        if (localId) linkedAgentIds.push(localId);
      }

      const linkedAgencyIds: string[] = [];
      for (const agencySnapshot of snapshot.harness.agencies) {
        const localId = await this.resolveAgency(projectId, agencySnapshot.ref, agencySnapshot.name);
        if (localId) linkedAgencyIds.push(localId);
      }

      await this.projectRepository.update(projectId, {
        name: snapshot.meta.name,
        icon: snapshot.meta.icon ?? null,
        image: snapshot.meta.image ?? null,
        description: snapshot.meta.description ?? null,
        visibility: snapshot.meta.visibility,
        linkedAgentIds,
        linkedAgencyIds,
        linkedAgencyId: linkedAgencyIds[0] ?? null,
        remoteVersion: snapshot.meta.remoteVersion ?? project.remoteVersion,
      });

      if (snapshot.memories.scopeSetting) {
        await this.memoryRepository.upsertScopeSetting({
          scopeType: MemoryScopeType.PROJECT,
          scopeId: projectId,
          enabled: snapshot.memories.scopeSetting.enabled,
          maxContextEntries: snapshot.memories.scopeSetting.maxContextEntries,
          config: snapshot.memories.scopeSetting.config ?? null,
        });
      }

      for (const memorySnapshot of snapshot.memories.entries) {
        await this.mergeMemory(projectId, memorySnapshot);
      }

      for (const conversationSnapshot of snapshot.conversations.items) {
        await this.mergeConversation(projectId, conversationSnapshot);
      }

      const syncedAt = new Date();
      await this.projectRepository.update(projectId, {
        lastSyncedAt: syncedAt,
        lastSyncStatus: ProjectSyncStatus.SUCCESS,
        lastSyncError: null,
        pendingSyncPush: false,
      });

      const updated = await this.projectRepository.findById(projectId);
      if (!updated) {
        throw new NotFoundException(`Project not found after sync: ${projectId}`);
      }
      return updated;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown sync error';
      await this.projectRepository.update(projectId, {
        lastSyncStatus: ProjectSyncStatus.ERROR,
        lastSyncError: message,
      });
      throw error;
    }
  }

  private async resolveAgent(projectId: string, harnessRef: string, name: string): Promise<string | null> {
    const mappedId = await this.harnessRefResolver.resolveLocalId(projectId, harnessRef);
    if (mappedId) {
      try {
        await this.agentRepository.findAgentById(mappedId as UUID);
        await this.harnessRefResolver.registerMapping({
          projectId,
          entityType: 'agent',
          harnessRef,
          localId: mappedId,
          remoteRef: harnessRef,
        });
        return mappedId;
      } catch {
        // fall through to name match
      }
    }

    const agents = await this.agentRepository.findAllAgents();
    const matched = agents.find((agent) => agent.name === name);
    if (!matched) {
      return null;
    }

    await this.harnessRefResolver.registerMapping({
      projectId,
      entityType: 'agent',
      harnessRef,
      localId: matched.id,
      remoteRef: harnessRef,
    });
    return matched.id;
  }

  private async resolveAgency(projectId: string, harnessRef: string, name: string): Promise<string | null> {
    const mappedId = await this.harnessRefResolver.resolveLocalId(projectId, harnessRef);
    if (mappedId) {
      try {
        await this.agencyRepository.findById(mappedId as UUID);
        await this.harnessRefResolver.registerMapping({
          projectId,
          entityType: 'agency',
          harnessRef,
          localId: mappedId,
          remoteRef: harnessRef,
        });
        return mappedId;
      } catch {
        // fall through to name match
      }
    }

    const agencies = await this.agencyRepository.findAll();
    const matched = agencies.find((agency) => agency.name === name);
    if (!matched) {
      return null;
    }

    await this.harnessRefResolver.registerMapping({
      projectId,
      entityType: 'agency',
      harnessRef,
      localId: matched.id,
      remoteRef: harnessRef,
    });
    return matched.id;
  }

  private async mergeMemory(projectId: string, memorySnapshot: ProjectSnapshotV1['memories']['entries'][number]): Promise<void> {
    const mappedId = await this.harnessRefResolver.resolveLocalId(projectId, memorySnapshot.ref);
    const existing = mappedId ? await this.memoryRepository.findMemoryById(mappedId as UUID) : null;

    if (existing && existing.scopeType === MemoryScopeType.PROJECT && existing.scopeId === projectId) {
      const incomingUpdatedAt = new Date(memorySnapshot.updatedAt).getTime();
      const existingUpdatedAt = existing.updatedAt.getTime();
      if (incomingUpdatedAt <= existingUpdatedAt) {
        return;
      }

      await this.updateMemoryUseCase.execute({
        id: existing.id,
        title: memorySnapshot.title,
        content: memorySnapshot.content,
        tags: memorySnapshot.tags ?? null,
        active: memorySnapshot.active,
        source: memorySnapshot.source ?? null,
      });
      return;
    }

    const created = await this.createMemoryUseCase.execute({
      scopeType: MemoryScopeType.PROJECT,
      scopeId: projectId,
      title: memorySnapshot.title,
      content: memorySnapshot.content,
      tags: memorySnapshot.tags ?? null,
      active: memorySnapshot.active,
      source: memorySnapshot.source ?? null,
    });

    await this.harnessRefResolver.registerMapping({
      projectId,
      entityType: 'memory',
      harnessRef: memorySnapshot.ref,
      localId: created.id,
      remoteRef: memorySnapshot.ref,
    });
  }

  private async mergeConversation(projectId: string, conversationSnapshot: ProjectSnapshotV1['conversations']['items'][number]): Promise<void> {
    let conversationId = await this.harnessRefResolver.resolveLocalId(projectId, conversationSnapshot.ref);
    let conversation = conversationId ? await this.conversationRepository.findConversationById(conversationId as UUID).catch(() => null) : null;

    const targetId = conversationSnapshot.targetRef ? await this.resolveTarget(projectId, conversationSnapshot.targetRef, conversationSnapshot.kind) : null;

    if (!conversation) {
      conversation = await this.conversationRepository.createConversation({
        title: conversationSnapshot.title,
        kind: conversationSnapshot.kind,
        surface: conversationSnapshot.surface,
        targetId,
        targetName: conversationSnapshot.targetName ?? null,
        projectId,
        pinned: conversationSnapshot.pinned ?? false,
      });
      conversationId = conversation.id;
    } else {
      const incomingUpdatedAt = new Date(conversationSnapshot.updatedAt).getTime();
      const existingUpdatedAt = conversation.updatedAt.getTime();
      if (incomingUpdatedAt > existingUpdatedAt) {
        conversation = await this.conversationRepository.updateConversation(conversation.id, {
          title: conversationSnapshot.title,
          kind: conversationSnapshot.kind,
          surface: conversationSnapshot.surface,
          targetId,
          targetName: conversationSnapshot.targetName ?? null,
          pinned: conversationSnapshot.pinned ?? false,
          projectId,
        });
      }
    }

    await this.harnessRefResolver.registerMapping({
      projectId,
      entityType: 'conversation',
      harnessRef: conversationSnapshot.ref,
      localId: conversation.id,
      remoteRef: conversationSnapshot.ref,
    });

    for (const messageSnapshot of conversationSnapshot.messages) {
      await this.mergeMessage(conversation.id, messageSnapshot);
    }
  }

  private async resolveTarget(projectId: string, targetRef: string, kind: ConversationKind): Promise<string | null> {
    const mappedId = await this.harnessRefResolver.resolveLocalId(projectId, targetRef);
    if (mappedId) {
      return mappedId;
    }

    try {
      const parsed = parseHarnessRef(targetRef);
      if (kind === ConversationKind.AGENCY && parsed.type === 'agency') {
        await this.agencyRepository.findById(parsed.id as UUID);
        return parsed.id;
      }
      if (kind === ConversationKind.AGENT && parsed.type === 'agent') {
        await this.agentRepository.findAgentById(parsed.id as UUID);
        return parsed.id;
      }
    } catch {
      return null;
    }

    return null;
  }

  private async mergeMessage(conversationId: string, messageSnapshot: ProjectSnapshotV1['conversations']['items'][number]['messages'][number]): Promise<void> {
    let messageId: string | null = null;
    try {
      const parsed = parseHarnessRef(messageSnapshot.ref);
      if (parsed.type === 'message') {
        messageId = parsed.id;
      }
    } catch {
      messageId = null;
    }

    const existing = messageId ? await this.messageRepository.findOne({ where: { id: messageId as UUID } }) : null;
    const content = messageSnapshot.content as string | MessageContentPart[];
    if (existing) {
      const incomingUpdatedAt = new Date(messageSnapshot.createdAt).getTime();
      const existingUpdatedAt = existing.createdAt.getTime();
      if (incomingUpdatedAt <= existingUpdatedAt) {
        return;
      }

      existing.role = messageSnapshot.role;
      existing.content = content;
      existing.input = messageSnapshot.input ?? null;
      existing.output = messageSnapshot.output ?? null;
      await this.messageRepository.save(existing);
      return;
    }

    await this.messageRepository.save(
      this.messageRepository.create({
        ...(messageId ? { id: messageId as UUID } : {}),
        conversationId: conversationId as UUID,
        role: messageSnapshot.role,
        content,
        input: messageSnapshot.input ?? null,
        output: messageSnapshot.output ?? null,
        createdAt: new Date(messageSnapshot.createdAt),
      }),
    );
  }

  // --- V2 Resource Apply Methods ---

  private async applyProviders(snapshot: ProjectSnapshotV2, refMap: Map<string, string>): Promise<void> {
    const allProviders = await this.providersRepository.findAll();
    for (const p of snapshot.providers) {
      const existing = allProviders.find((local) => local.name === p.name && local.baseUrl === p.baseUrl);
      if (existing) {
        refMap.set(p.ref, existing.id);
      } else {
        const created = await this.providersRepository.create({ name: p.name, baseUrl: p.baseUrl });
        refMap.set(p.ref, created.id);
      }
    }
  }

  private async applyModels(snapshot: ProjectSnapshotV2, refMap: Map<string, string>): Promise<void> {
    for (const m of snapshot.models) {
      const providerId = refMap.get(m.providerRef);
      if (!providerId) continue;
      const providerModels = await this.modelsRepository.findByProvider(providerId);
      const existing = providerModels.find((local) => local.name === m.name);
      if (existing) {
        refMap.set(m.ref, existing.id);
      } else {
        this.logger.warn(`Model "${m.name}" not found locally for provider ${providerId}, skipping`);
      }
    }
  }

  private async applyMcps(snapshot: ProjectSnapshotV2, refMap: Map<string, string>, projectId: string): Promise<void> {
    const allMcps = await this.mcpRepository.findAll();
    for (const m of snapshot.mcps) {
      const existing = allMcps.find((local) => local.name === m.name);
      if (existing) {
        refMap.set(m.ref, existing.id);
      } else {
        const created = await this.mcpRepository.create({
          name: m.name,
          transport: m.transport as never,
          command: m.command ?? undefined,
          args: m.args ?? undefined,
          url: m.url ?? undefined,
          isProjectShadow: true,
          originProjectId: projectId as UUID,
        });
        refMap.set(m.ref, created.id);
      }
    }
  }

  private async applySkills(snapshot: ProjectSnapshotV2, refMap: Map<string, string>, _projectId: string): Promise<void> {
    for (const s of snapshot.skills) {
      const existing = await this.skillRepository.findByName(s.name);
      if (existing) {
        refMap.set(s.ref, existing.id);
      } else {
        const created = await this.skillRepository.create({ name: s.name, description: s.description });
        refMap.set(s.ref, created.id);
        // Files will need to be added through the skill file mechanism — skipped for now as it requires the file sync service
      }
    }
  }
}
