import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { BrowseSessionEntity } from '@/server/lilka/browse-sessions/domain/entities/browse-session.entity';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TaskRevisionEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { type ProjectSnapshot, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import type { MessageContentPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';

/** Imports V3 as fresh project-owned resources. Name lookup is deliberately forbidden. */
@Injectable()
export class ApplyProjectSnapshotUseCase {
  constructor(
    @InjectPinoLogger(ApplyProjectSnapshotUseCase.name) readonly _logger: PinoLogger,
    private readonly projects: ProjectRepository,
    private readonly agents: AgentRepository,
    private readonly agencies: AgencyRepository,
    private readonly steps: StepRepository,
    private readonly memories: MemoryRepository,
    private readonly createMemory: CreateMemoryUseCase,
    private readonly conversations: ConversationRepository,
    private readonly commands: CommandRepository,
    private readonly mcps: McpRepository,
    private readonly refs: HarnessRefResolverService,
    @InjectRepository(MessageEntity) private readonly messages: Repository<MessageEntity>,
    @InjectRepository(SkillEntity) private readonly skills: Repository<SkillEntity>,
    @InjectRepository(SkillFileEntity) private readonly skillFiles: Repository<SkillFileEntity>,
    @InjectRepository(BrowseSessionEntity) private readonly browserSessions: Repository<BrowseSessionEntity>,
    @InjectRepository(RecordingEntity) private readonly recordings: Repository<RecordingEntity>,
    @InjectRepository(TriggerEntity) private readonly triggers: Repository<TriggerEntity>,
    @InjectRepository(ImprovementProposalEntity) private readonly improvements: Repository<ImprovementProposalEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(TaskCommentEntity) private readonly comments: Repository<TaskCommentEntity>,
    @InjectRepository(TaskRevisionEntity) private readonly revisions: Repository<TaskRevisionEntity>,
    @InjectRepository(ExecutionTraceEntity) private readonly traces: Repository<ExecutionTraceEntity>,
  ) {}

  async execute(projectId: string, input: ProjectSnapshot): Promise<ProjectEntity> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    const snapshot = ProjectSnapshotSchema.parse(input);
    await this.projects.update(projectId, { lastSyncStatus: ProjectSyncStatus.SYNCING, lastSyncError: null });
    try {
      const ids = new Map<string, string>();
      // The recipient selects a compatible local model after import: model/provider and all credentials are absent from V3.
      for (const item of snapshot.harness.agents) {
        const created = await this.agents.createAgent({
          name: item.name,
          description: item.description,
          emoji: item.emoji ?? null,
          type: item.type,
          systemPrompt: item.systemPrompt ?? null,
          toolUseMode: item.toolUseMode,
          skillUseMode: item.skillUseMode,
          mcpUseMode: item.mcpUseMode,
          scopeType: AgentScopeType.PROJECT,
          scopeProjectId: projectId as UUID,
          temperature: item.temperature ?? null,
          topP: item.topP ?? null,
          presencePenalty: item.presencePenalty ?? null,
          frequencyPenalty: item.frequencyPenalty ?? null,
          reasoningEffort: item.reasoningEffort ?? null,
        });
        ids.set(item.ref, created.id);
        await this.refs.registerMapping({ projectId, entityType: 'agent', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
      }
      for (const item of snapshot.harness.commands) {
        const created = await this.commands.createCommand({
          projectId: projectId as UUID,
          name: item.name,
          description: item.description,
          inputTemplate: item.inputTemplate ?? null,
        });
        ids.set(item.ref, created.id);
        await this.refs.registerMapping({ projectId, entityType: 'command', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
      }
      for (const item of snapshot.harness.mcps) {
        const created = await this.mcps.create({
          name: item.name,
          transport: McpTransport.STDIO,
          isProjectShadow: true,
          originProjectId: projectId as UUID,
        });
        await this.mcps.update(created.id, {
          tools: item.tools.map((tool) => ({ ...tool, mcpId: created.id as UUID, sourceName: item.name, group: item.name })) as never,
        });
        ids.set(item.ref, created.id);
        await this.refs.registerMapping({ projectId, entityType: 'mcp', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
      }
      for (const item of snapshot.harness.skills) {
        const skill = await this.skills.save(this.skills.create({ name: item.name, description: item.description, originProjectId: projectId }));
        await this.skillFiles.save(item.files.map((file) => this.skillFiles.create({ skill, path: file.path, content: file.content })));
        ids.set(item.ref, skill.id);
        await this.refs.registerMapping({ projectId, entityType: 'skill', harnessRef: item.ref, localId: skill.id, remoteRef: item.ref });
      }
      for (const item of snapshot.harness.agents) {
        const agentId = ids.get(item.ref);
        if (!agentId) throw new NotFoundException(`Imported agent mapping is missing: ${item.ref}`);
        const toolCallPermissions = [
          ...item.mcpRefs.flatMap((ref) => {
            const mcpId = ids.get(ref);
            return mcpId ? [{ kind: ToolCallPermissionKind.MCP, mcpId }] : [];
          }),
          ...item.skillRefs.flatMap((ref) => {
            const skillId = ids.get(ref);
            return skillId ? [{ kind: ToolCallPermissionKind.SKILL, skillId }] : [];
          }),
        ];
        // Internal tool permissions are intentionally absent from the portable package.
        await this.agents.updateAgent(agentId as UUID, { toolCallPermissions: toolCallPermissions as never });
      }
      const agencyIds: string[] = [];
      for (const item of snapshot.harness.agencies) {
        const agency = await this.agencies.create({
          name: item.name,
          description: item.description,
          emoji: item.emoji ?? null,
          outputFormat: item.outputFormat ? (item.outputFormat as OutputFormat) : undefined,
          originProjectId: projectId as UUID,
        });
        ids.set(item.ref, agency.id);
        agencyIds.push(agency.id);
        await this.refs.registerMapping({ projectId, entityType: 'agency', harnessRef: item.ref, localId: agency.id, remoteRef: item.ref });
      }
      for (const agency of snapshot.harness.agencies) {
        const agencyId = ids.get(agency.ref);
        if (!agencyId) throw new NotFoundException(`Imported agency mapping is missing: ${agency.ref}`);
        const stepIds = new Map<string, string>();
        for (const step of agency.steps) {
          const created = await this.steps.create({
            agencyId,
            name: step.name,
            description: step.description ?? undefined,
            order: step.order,
            stepKind: step.stepKind as never,
            maxRetries: step.maxRetries,
            agentId: step.agentRef ? ids.get(step.agentRef) : undefined,
          });
          stepIds.set(step.ref, created.id);
        }
        for (const step of agency.steps) {
          const id = stepIds.get(step.ref);
          if (!id) throw new NotFoundException(`Imported step mapping is missing: ${step.ref}`);
          await this.steps.update({
            id,
            allowedNextStepIds: step.allowedNextStepRefs.map((ref) => stepIds.get(ref)).filter((x): x is string => Boolean(x)),
            parentId: step.parentRef ? (stepIds.get(step.parentRef) ?? null) : null,
            subAgencyId: step.subAgencyRef ? (ids.get(step.subAgencyRef) ?? null) : null,
          });
        }
      }
      for (const memory of snapshot.memories.entries) {
        const created = await this.createMemory.execute({
          scopeType: MemoryScopeType.PROJECT,
          scopeId: projectId,
          title: memory.title,
          content: memory.content,
          tags: memory.tags ?? null,
          active: memory.active,
          source: memory.source ?? null,
        });
        ids.set(memory.ref, created.id);
        await this.refs.registerMapping({ projectId, entityType: 'memory', harnessRef: memory.ref, localId: created.id, remoteRef: memory.ref });
      }
      if (snapshot.memories.scopeSetting)
        await this.memories.upsertScopeSetting({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId, ...snapshot.memories.scopeSetting });
      for (const conversation of snapshot.conversations.items) await this.importConversation(projectId, conversation, ids);
      for (const item of snapshot.tasks.items) {
        const created = await this.tasks.save(
          this.tasks.create({
            projectId,
            type: item.type as never,
            status: item.status as never,
            input: item.input ?? '',
            output: item.output ?? null,
            agencyId: item.agencyRef ? (ids.get(item.agencyRef) ?? null) : null,
          }),
        );
        ids.set(item.ref, created.id);
      }
      for (const item of snapshot.tasks.traces) {
        const created = await this.traces.save(
          this.traces.create({
            projectId,
            taskId: item.taskRef ? (ids.get(item.taskRef) ?? null) : null,
            status: item.status as never,
            completedAt: item.completedAt ? new Date(item.completedAt) : null,
          }),
        );
        ids.set(item.ref, created.id);
      }
      for (const item of snapshot.tasks.revisions) {
        const taskId = ids.get(item.taskRef);
        if (!taskId) continue;
        const created = await this.revisions.save(
          this.revisions.create({
            taskId,
            lineageId: item.lineageRef,
            baseSha: item.baseSha,
            headSha: item.headSha,
            branch: item.branch,
            changedFiles: item.changedFiles,
            executionStatus: item.executionStatus as never,
            reviewStatus: item.reviewStatus as never,
            attempt: 1,
          }),
        );
        ids.set(item.ref, created.id);
      }
      await this.comments.save(
        snapshot.tasks.comments.flatMap((item) => {
          const taskId = ids.get(item.taskRef);
          return taskId
            ? [
                this.comments.create({
                  taskId,
                  lineageId: item.lineageRef ?? null,
                  type: item.type as never,
                  authorType: item.authorType as never,
                  authorName: item.authorName ?? null,
                  body: item.body,
                  evidence: item.evidence as never,
                }),
              ]
            : [];
        }),
      );
      await this.browserSessions.save(
        snapshot.browserSessions.map((item) =>
          this.browserSessions.create({
            name: item.name,
            cliSessionName: `project-${projectId}-${crypto.randomUUID()}`,
            scope: 'project',
            projectId,
            target: 'local',
            headless: item.headless,
            defaultForScope: item.defaultForProject,
            status: 'created',
            refreshEnabled: false,
            metadata: null,
          }),
        ),
      );
      // Recordings are metadata only: a recipient never receives a source path or media file.
      await this.recordings.save(
        snapshot.recordings.map((item) =>
          this.recordings.create({
            projectId,
            name: item.name,
            filename: localFilename(item.filename),
            durationMs: item.durationMs,
            fileSize: item.fileSize,
            sources: item.sources,
          }),
        ),
      );
      // Imported triggers are inert until their destination-specific folder and schedule are reviewed.
      await this.triggers.save(
        snapshot.triggers.map((item) =>
          this.triggers.create({
            type: item.type as TriggerEntity['type'],
            name: item.name ?? undefined,
            projectId,
            agencyId: item.agencyRef ? ids.get(item.agencyRef) : undefined,
            agentId: item.agentRef ? ids.get(item.agentRef) : undefined,
            isActive: false,
            filePattern: item.filePattern ?? undefined,
            cronExpression: item.cronExpression ?? undefined,
            timezone: item.timezone ?? undefined,
            resumePrompt: item.resumePrompt ?? undefined,
          }),
        ),
      );
      // Crossing machines never carries permission to apply a proposal automatically.
      await this.improvements.save(
        snapshot.improvements.map((item) =>
          this.improvements.create({
            projectId,
            targetType: item.targetType as never,
            targetId: item.targetRef ? (ids.get(item.targetRef) ?? null) : null,
            title: item.title,
            rationale: item.rationale ?? null,
            proposedChange: item.proposedChange ?? null,
            validationPlan: item.validationPlan ?? null,
            riskAssessment: item.riskAssessment ?? null,
            status: ImprovementProposalStatus.PENDING,
            metadata: { sharedImport: { sourceRef: item.ref, originalStatus: item.status, requiresReview: true } },
          }),
        ),
      );
      await this.projects.update(projectId, {
        name: snapshot.meta.name,
        emoji: snapshot.meta.emoji ?? null,
        description: snapshot.meta.description ?? null,
        visibility: snapshot.meta.visibility,
        linkedAgentIds: snapshot.meta.linkedAgentRefs.map((ref) => ids.get(ref)).filter((x): x is string => Boolean(x)),
        linkedAgencyIds: agencyIds,
        linkedAgencyId: agencyIds[0] ?? null,
        remoteVersion: snapshot.meta.remoteVersion ?? project.remoteVersion,
        lastSyncedAt: new Date(),
        lastSyncStatus: ProjectSyncStatus.SUCCESS,
        lastSyncError: null,
        pendingSyncPush: false,
      });
      const updated = await this.projects.findById(projectId);
      if (!updated) throw new NotFoundException(`Project not found after snapshot import: ${projectId}`);
      return updated;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown sync error';
      await this.projects.update(projectId, { lastSyncStatus: ProjectSyncStatus.ERROR, lastSyncError: message });
      throw error;
    }
  }

  private async importConversation(projectId: string, source: ProjectSnapshot['conversations']['items'][number], ids: Map<string, string>) {
    const targetId = source.targetRef ? (ids.get(source.targetRef) ?? null) : null;
    const conversation = await this.conversations.createConversation({
      title: source.title,
      kind: source.kind,
      surface: source.surface,
      targetId,
      targetName: source.targetName ?? null,
      projectId,
      pinned: source.pinned ?? false,
    });
    await this.refs.registerMapping({ projectId, entityType: 'conversation', harnessRef: source.ref, localId: conversation.id, remoteRef: source.ref });
    await this.messages.save(
      source.messages.map((m) =>
        this.messages.create({
          conversationId: conversation.id as UUID,
          role: m.role,
          content: m.content as string | MessageContentPart[],
          input: m.input ?? null,
          output: m.output ?? null,
          createdAt: new Date(m.createdAt),
        }),
      ),
    );
  }
}

function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}
