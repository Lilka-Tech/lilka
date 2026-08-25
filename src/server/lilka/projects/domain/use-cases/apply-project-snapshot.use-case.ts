import * as path from 'node:path';
import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/domain/repositories/agency-version.repository';
import { CreateVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/create-version.use-case';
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
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { AgencyStepOrderService } from '@/server/lilka/steps/domain/services/agency-step-order.service';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TaskRevisionEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision.entity';
import { TaskRevisionSetEntity } from '@/server/lilka/workspace-lineages/domain/entities/task-revision-set.entity';
import { WorkspaceBundleEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle.entity';
import { WorkspaceBundlePromotionEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle-promotion.entity';
import { WorkspaceBundlePromotionMemberEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle-promotion-member.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { WorkspaceBundleStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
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
import { ProjectSnapshotUnitOfWorkContract } from '../contracts/project-snapshot-unit-of-work.contract';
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
    private readonly agencyFinalStepService: AgencyFinalStepService,
    private readonly agencyStepOrderService: AgencyStepOrderService,
    @Optional() private readonly createAgencyVersion?: CreateVersionUseCase,
    @Optional() private readonly unitOfWork?: ProjectSnapshotUnitOfWorkContract,
    @Optional() private readonly agencyVersions?: AgencyVersionRepository,
    @Optional() @InjectRepository(WorkspaceBundleEntity) private readonly workspaceBundles?: Repository<WorkspaceBundleEntity>,
    @Optional() @InjectRepository(WorkspaceLineageEntity) private readonly workspaceLineages?: Repository<WorkspaceLineageEntity>,
    @Optional() @InjectRepository(TaskRevisionSetEntity) private readonly revisionSets?: Repository<TaskRevisionSetEntity>,
    @Optional()
    @InjectRepository(WorkspaceBundlePromotionEntity)
    private readonly workspacePromotions?: Repository<WorkspaceBundlePromotionEntity>,
    @Optional()
    @InjectRepository(WorkspaceBundlePromotionMemberEntity)
    private readonly workspacePromotionMembers?: Repository<WorkspaceBundlePromotionMemberEntity>,
  ) {}

  async execute(projectId: string, input: ProjectSnapshot): Promise<ProjectEntity> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    const snapshot = ProjectSnapshotSchema.parse(input);
    this.assertAllReferences(snapshot);
    if (!this.unitOfWork) {
      // Kept only for isolated legacy unit tests that construct the use case by
      // hand. Nest always provides the real TypeORM unit of work.
      return this.applyValidatedSnapshot(projectId, snapshot, project);
    }
    return this.unitOfWork.run(this, (transactional) => transactional.applyValidatedSnapshot(projectId, snapshot, project));
  }

  private async applyValidatedSnapshot(projectId: string, snapshot: ProjectSnapshot, project: ProjectEntity): Promise<ProjectEntity> {
    await this.projects.update(projectId, { lastSyncStatus: ProjectSyncStatus.SYNCING, lastSyncError: null });
    const ids = new Map<string, string>();
    const newAgencyIds = new Set<string>();
    // The recipient selects a compatible local model after import: model/provider and all credentials are absent from V3.
    for (const item of snapshot.harness.agents) {
      const existingId = await this.resolveExistingAgent(projectId, item.ref);
      const payload = {
        name: item.name,
        description: item.description,
        emoji: item.emoji ?? null,
        type: item.type,
        systemPrompt: item.systemPrompt ?? null,
        toolUseMode: item.toolUseMode,
        skillUseMode: item.skillUseMode,
        mcpUseMode: item.mcpUseMode,
        toolExecutionMode: item.toolExecutionMode,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: projectId as UUID,
        temperature: item.temperature ?? null,
        topP: item.topP ?? null,
        presencePenalty: item.presencePenalty ?? null,
        frequencyPenalty: item.frequencyPenalty ?? null,
        reasoningEffort: item.reasoningEffort ?? null,
        executionSequence: item.executionSequence ?? [],
      };
      const created = existingId ? await this.agents.updateAgent(existingId as UUID, payload) : await this.agents.createAgent(payload);
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'agent', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    for (const item of snapshot.harness.commands) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const payload = {
        projectId: projectId as UUID,
        name: item.name,
        description: item.description,
        inputTemplate: item.inputTemplate ?? null,
      };
      const created = existingId ? await this.commands.updateCommand(projectId, existingId, payload) : await this.commands.createCommand(payload);
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'command', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    for (const item of snapshot.harness.mcps) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const payload = {
        name: item.name,
        transport: McpTransport.STDIO,
        isProjectShadow: true,
        originProjectId: projectId as UUID,
      };
      const created = existingId ? await this.mcps.update(existingId as UUID, payload) : await this.mcps.create(payload);
      await this.mcps.update(created.id, {
        tools: item.tools.map((tool) => ({ ...tool, mcpId: created.id as UUID, sourceName: item.name, group: item.name })) as never,
      });
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'mcp', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    for (const item of snapshot.harness.skills) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.skills.findOne({ where: { id: existingId, originProjectId: projectId } }) : null;
      const skill = await this.skills.save(
        this.skills.create({ ...(existing ?? {}), name: item.name, description: item.description, originProjectId: projectId }),
      );
      if (existing) await this.skillFiles.delete({ skill: { id: skill.id } });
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
      const existingId = await this.resolveExistingAgency(projectId, item.ref);
      const payload = {
        name: item.name,
        description: item.description,
        emoji: item.emoji ?? null,
        outputFormat: item.outputFormat ? (item.outputFormat as OutputFormat) : undefined,
        projectId: projectId as UUID,
        originProjectId: projectId as UUID,
      };
      const agency = existingId ? await this.agencies.update(existingId as UUID, payload) : await this.agencies.create(payload);
      if (!existingId) newAgencyIds.add(agency.id);
      ids.set(item.ref, agency.id);
      agencyIds.push(agency.id);
      await this.refs.registerMapping({ projectId, entityType: 'agency', harnessRef: item.ref, localId: agency.id, remoteRef: item.ref });
    }
    for (const agency of snapshot.harness.agencies) {
      const agencyId = ids.get(agency.ref);
      if (!agencyId) throw new NotFoundException(`Imported agency mapping is missing: ${agency.ref}`);
      const stepIds = new Map<string, string>();
      const terminals = await this.agencyFinalStepService.ensureTerminalSteps(agencyId as UUID);
      const canonicalOrders = this.agencyStepOrderService.canonicalOrders(
        agency.steps.map((step) => ({
          id: step.ref,
          order: step.order,
          parentId: step.parentRef,
          stepKind: this.agencyFinalStepService.classifyTerminalStep({ name: step.name, stepKind: step.stepKind as never }) ?? (step.stepKind as never),
        })),
      );
      for (const step of agency.steps) {
        const terminalKind = this.agencyFinalStepService.classifyTerminalStep({ name: step.name, stepKind: step.stepKind as never });
        if (terminalKind) {
          stepIds.set(step.ref, terminalKind === 'final' ? terminals.finalStep.id : terminals.failStep.id);
          continue;
        }
        const existingStepId = await this.resolveExistingStep(projectId, step.ref, agencyId);
        const stepPayload = {
          agencyId,
          name: step.name,
          description: step.description ?? undefined,
          order: canonicalOrders.get(step.ref)?.order,
          stepKind: step.stepKind as never,
          maxRetries: step.maxRetries,
          agentId: step.agentRef ? this.requiredMapping(ids, step.agentRef, 'step agent') : undefined,
        };
        const created = existingStepId ? await this.steps.update({ id: existingStepId, ...stepPayload }) : await this.steps.create(stepPayload);
        if (!created) throw new NotFoundException(`Imported step could not be reconciled: ${step.ref}`);
        stepIds.set(step.ref, created.id);
        await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: step.ref, localId: created.id, remoteRef: step.ref });
      }
      for (const step of agency.steps) {
        if (this.agencyFinalStepService.classifyTerminalStep({ name: step.name, stepKind: step.stepKind as never })) continue;
        const id = stepIds.get(step.ref);
        if (!id) throw new NotFoundException(`Imported step mapping is missing: ${step.ref}`);
        await this.steps.update({
          id,
          allowedNextStepIds: step.allowedNextStepRefs.map((ref) => this.requiredMapping(stepIds, ref, 'step route')),
          parentId: step.parentRef ? this.requiredMapping(stepIds, step.parentRef, 'step parent') : null,
          subAgencyId: step.subAgencyRef ? this.requiredMapping(ids, step.subAgencyRef, 'step sub-agency') : null,
        });
      }
      const retainedStepIds = new Set([terminals.finalStep.id, terminals.failStep.id, ...stepIds.values()]);
      for (const stale of await this.steps.findByAgency(agencyId)) {
        if (!retainedStepIds.has(stale.id)) await this.steps.delete(stale.id);
      }
      if (agency.versions.length && this.agencyVersions) {
        const existingVersions = await this.agencyVersions.findVersionsByAgency(agencyId as UUID);
        for (const version of agency.versions) {
          const existingVersion = existingVersions.find((candidate) => candidate.version === version.version);
          if (existingVersion) {
            await this.agencyVersions.updateVersion(existingVersion.id, {
              snapshotJson: version.snapshotJson as never,
              isCurrent: version.isCurrent,
            });
          } else {
            await this.agencyVersions.saveVersion({ agencyId, ...version, snapshotJson: version.snapshotJson as never });
          }
        }
      } else if (newAgencyIds.has(agencyId)) {
        const importedAgency = await this.agencies.findById(agencyId as UUID);
        await this.createAgencyVersion?.execute({
          agencyId,
          snapshotJson: Object.fromEntries(Object.entries(importedAgency)),
          isCurrent: true,
          version: 0,
        });
      }
    }
    for (const memory of snapshot.memories.entries) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, memory.ref);
      const payload = {
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId as UUID,
        title: memory.title,
        content: memory.content,
        tags: memory.tags ?? null,
        active: memory.active,
        source: memory.source ?? null,
      };
      const created = existingId ? await this.memories.updateMemory(existingId as UUID, payload) : await this.createMemory.execute(payload);
      if (!created) throw new NotFoundException(`Imported memory could not be reconciled: ${memory.ref}`);
      ids.set(memory.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'memory', harnessRef: memory.ref, localId: created.id, remoteRef: memory.ref });
    }
    if (snapshot.memories.scopeSetting)
      await this.memories.upsertScopeSetting({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId, ...snapshot.memories.scopeSetting });
    for (const conversation of snapshot.conversations.items) await this.importConversation(projectId, conversation, ids);
    for (const item of snapshot.tasks.items) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.tasks.findOne({ where: { id: existingId, projectId } }) : null;
      const created = await this.tasks.save(
        this.tasks.create({
          ...(existing ?? {}),
          projectId,
          type: item.type as never,
          status: item.status as never,
          input: item.input ?? '',
          output: item.output ?? null,
          agencyId: item.agencyRef ? this.requiredMapping(ids, item.agencyRef, 'task agency') : null,
        }),
      );
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    for (const item of snapshot.tasks.traces) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.traces.findOne({ where: { id: existingId, projectId } }) : null;
      const created = await this.traces.save(
        this.traces.create({
          ...(existing ?? {}),
          projectId,
          taskId: item.taskRef ? (ids.get(item.taskRef) ?? null) : null,
          conversationId: item.conversationRef ? this.requiredMapping(ids, item.conversationRef, 'trace conversation') : null,
          status: item.status as never,
          completedAt: item.completedAt ? new Date(item.completedAt) : null,
        }),
      );
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    if (snapshot.workspaces.bundles.length && !this.workspaceBundles) throw new NotFoundException('Workspace bundle repository is unavailable');
    if (snapshot.workspaces.lineages.length && !this.workspaceLineages) throw new NotFoundException('Workspace lineage repository is unavailable');
    if (snapshot.workspaces.revisionSets.length && !this.revisionSets) throw new NotFoundException('Task revision set repository is unavailable');
    if (snapshot.workspaces.promotions.length && (!this.workspacePromotions || !this.workspacePromotionMembers)) {
      throw new NotFoundException('Workspace promotion repositories are unavailable');
    }
    for (const item of snapshot.workspaces.bundles) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.workspaceBundles?.findOne({ where: { id: existingId, projectId } }) : null;
      const saved = await this.workspaceBundles?.save(
        this.workspaceBundles.create({
          ...(existing ?? {}),
          projectId,
          rootTaskId: item.rootTaskRef ? this.requiredMapping(ids, item.rootTaskRef, 'workspace bundle task') : null,
          rootConversationId: item.rootConversationRef ? this.requiredMapping(ids, item.rootConversationRef, 'workspace bundle conversation') : null,
          // Runtime paths are machine-owned. An imported bundle is deliberately
          // left without a managed root so the local provisioner can rebuild it.
          sourceRootPath: project.localFolderPath ?? '',
          activeCompositeRootPath: null,
          status: WorkspaceBundleStatus.DEGRADED,
          schemaVersion: item.schemaVersion,
          preparationError: 'Imported workspace history requires local reprovisioning',
          retentionUntil: item.retentionUntil ? new Date(item.retentionUntil) : null,
          lastMeaningfulActivityAt: item.lastMeaningfulActivityAt ? new Date(item.lastMeaningfulActivityAt) : null,
        }),
      );
      if (!saved) throw new NotFoundException(`Imported workspace bundle could not be reconciled: ${item.ref}`);
      ids.set(item.ref, saved.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    for (const item of snapshot.workspaces.lineages) {
      const bundleId = this.requiredMapping(ids, item.bundleRef, 'workspace lineage bundle');
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.workspaceLineages?.findOne({ where: { id: existingId, projectId } }) : null;
      const repositoryPath = project.localFolderPath ? path.resolve(project.localFolderPath, item.repositoryRelativePath) : item.repositoryRelativePath;
      const saved = await this.workspaceLineages?.save(
        this.workspaceLineages.create({
          ...(existing ?? {}),
          projectId,
          workspaceBundleId: bundleId,
          repositoryRelativePath: item.repositoryRelativePath,
          repositoryId: item.repositoryId ?? null,
          repositoryPath,
          rootTaskId: item.rootTaskRef ? this.requiredMapping(ids, item.rootTaskRef, 'workspace lineage task') : null,
          rootConversationId: item.rootConversationRef ? this.requiredMapping(ids, item.rootConversationRef, 'workspace lineage conversation') : null,
          parentLineageId: null,
          forkedFromRevisionId: null,
          destinationBranch: item.destinationBranch,
          baseSha: item.baseSha,
          continuationHeadSha: item.continuationHeadSha,
          activeWorktreePath: null,
          activeBranch: null,
          activeTaskId: null,
          activeSessionId: null,
          status: item.status as never,
          promotedRevisionId: null,
          retentionUntil: item.retentionUntil ? new Date(item.retentionUntil) : null,
          promotedAt: item.promotedAt ? new Date(item.promotedAt) : null,
          abandonedAt: item.abandonedAt ? new Date(item.abandonedAt) : null,
          lastMeaningfulActivityAt: item.lastMeaningfulActivityAt ? new Date(item.lastMeaningfulActivityAt) : null,
          promotionEligibleAt: null,
          pendingFeedback: item.pendingFeedback,
          promotionError: item.promotionError ?? null,
        }),
      );
      if (!saved) throw new NotFoundException(`Imported workspace lineage could not be reconciled: ${item.ref}`);
      ids.set(item.ref, saved.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    for (const item of snapshot.workspaces.revisionSets) {
      const taskId = this.requiredMapping(ids, item.taskRef, 'revision set task');
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.revisionSets?.findOne({ where: { id: existingId, taskId } }) : null;
      const saved = await this.revisionSets?.save(
        this.revisionSets.create({
          ...(existing ?? {}),
          taskId,
          attempt: item.attempt,
          executionAttemptId: item.executionAttemptRef ?? null,
          workspaceBundleId: this.requiredMapping(ids, item.bundleRef, 'revision set bundle'),
          status: item.status as never,
          executionStatus: (item.executionStatus as never) ?? null,
          expectedMemberCount: item.expectedMemberCount,
          capturedMemberCount: item.capturedMemberCount,
        }),
      );
      if (!saved) throw new NotFoundException(`Imported task revision set could not be reconciled: ${item.ref}`);
      ids.set(item.ref, saved.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    for (const item of snapshot.tasks.revisions) {
      const taskId = ids.get(item.taskRef);
      if (!taskId) continue;
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.revisions.findOne({ where: { id: existingId, taskId } }) : null;
      const created = await this.revisions.save(
        this.revisions.create({
          ...(existing ?? {}),
          taskId,
          attempt: item.attempt,
          executionAttemptId: item.executionAttemptRef ?? null,
          revisionSetId: item.revisionSetRef ? this.requiredMapping(ids, item.revisionSetRef, 'revision set') : null,
          lineageId: ids.get(item.lineageRef) ?? item.lineageRef,
          parentRevisionId: null,
          observedStartSha: item.observedStartSha ?? null,
          baseSha: item.baseSha,
          headSha: item.headSha,
          branch: item.branch,
          worktreePath: null,
          changedFiles: item.changedFiles,
          validationSummary: item.validationSummary ?? null,
          executionStatus: item.executionStatus as never,
          traceId: item.traceRef ? this.requiredMapping(ids, item.traceRef, 'revision trace') : null,
          reviewStatus: item.reviewStatus as never,
          reviewedBy: item.reviewedBy ?? null,
          reviewNote: item.reviewNote ?? null,
          reviewedAt: item.reviewedAt ? new Date(item.reviewedAt) : null,
          promotedAt: item.promotedAt ? new Date(item.promotedAt) : null,
          promotionError: item.promotionError ?? null,
        }),
      );
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    for (const item of snapshot.tasks.revisions) {
      if (!item.parentRevisionRef) continue;
      const revisionId = this.requiredMapping(ids, item.ref, 'revision');
      await this.revisions.update(revisionId, { parentRevisionId: this.requiredMapping(ids, item.parentRevisionRef, 'parent revision') });
    }
    for (const item of snapshot.workspaces.lineages) {
      const lineageId = this.requiredMapping(ids, item.ref, 'workspace lineage');
      await this.workspaceLineages?.update(lineageId, {
        parentLineageId: item.parentLineageRef ? this.requiredMapping(ids, item.parentLineageRef, 'parent lineage') : null,
        forkedFromRevisionId: item.forkedFromRevisionRef ? this.requiredMapping(ids, item.forkedFromRevisionRef, 'fork revision') : null,
        promotedRevisionId: item.promotedRevisionRef ? this.requiredMapping(ids, item.promotedRevisionRef, 'promoted revision') : null,
      });
    }
    for (const item of snapshot.workspaces.promotions) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.workspacePromotions?.findOne({ where: { id: existingId } }) : null;
      const saved = await this.workspacePromotions?.save(
        this.workspacePromotions.create({
          ...(existing ?? {}),
          workspaceBundleId: this.requiredMapping(ids, item.bundleRef, 'promotion bundle'),
          revisionSetId: this.requiredMapping(ids, item.revisionSetRef, 'promotion revision set'),
          status: item.status as never,
          error: item.error ?? null,
          completedAt: item.completedAt ? new Date(item.completedAt) : null,
        }),
      );
      if (!saved) throw new NotFoundException(`Imported workspace promotion could not be reconciled: ${item.ref}`);
      ids.set(item.ref, saved.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
      for (const member of item.members) {
        const existingMemberId = await this.refs.resolveMappedLocalId(projectId, member.ref);
        const existingMember = existingMemberId ? await this.workspacePromotionMembers?.findOne({ where: { id: existingMemberId } }) : null;
        const savedMember = await this.workspacePromotionMembers?.save(
          this.workspacePromotionMembers.create({
            ...(existingMember ?? {}),
            promotionId: saved.id,
            lineageId: this.requiredMapping(ids, member.lineageRef, 'promotion member lineage'),
            revisionId: this.requiredMapping(ids, member.revisionRef, 'promotion member revision'),
            status: member.status as never,
            promotedSha: member.promotedSha ?? null,
            error: member.error ?? null,
            completedAt: member.completedAt ? new Date(member.completedAt) : null,
          }),
        );
        if (!savedMember) throw new NotFoundException(`Imported workspace promotion member could not be reconciled: ${member.ref}`);
        ids.set(member.ref, savedMember.id);
        await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: member.ref, localId: savedMember.id, remoteRef: member.ref });
      }
    }
    for (const item of snapshot.tasks.items) {
      const taskId = this.requiredMapping(ids, item.ref, 'task');
      await this.tasks.update(taskId, {
        // Older V3 packages could expose a lineage ref without exporting the
        // lineage aggregate. Do not turn that portable ref into a local FK.
        workspaceLineageId: item.lineageRef ? (ids.get(item.lineageRef) ?? null) : null,
        taskRevisionId: item.revisionRef ? this.requiredMapping(ids, item.revisionRef, 'task revision') : null,
      });
    }
    for (const item of snapshot.tasks.comments) {
      const taskId = ids.get(item.taskRef);
      if (!taskId) throw new NotFoundException(`Imported comment task mapping is missing: ${item.taskRef}`);
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.comments.findOne({ where: { id: existingId, taskId } }) : null;
      const saved = await this.comments.save(
        this.comments.create({
          ...(existing ?? {}),
          taskId,
          lineageId: item.lineageRef ? (ids.get(item.lineageRef) ?? item.lineageRef) : null,
          type: item.type as never,
          authorType: item.authorType as never,
          authorName: item.authorName ?? null,
          body: item.body,
          evidence: item.evidence as never,
        }),
      );
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    for (const item of snapshot.browserSessions) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.browserSessions.findOne({ where: { id: existingId, projectId } }) : null;
      const saved = await this.browserSessions.save(
        this.browserSessions.create({
          ...(existing ?? {}),
          name: item.name,
          cliSessionName: existing?.cliSessionName ?? `project-${projectId}-${crypto.randomUUID()}`,
          scope: 'project',
          projectId,
          target: 'local',
          headless: item.headless,
          defaultForScope: item.defaultForProject,
          status: 'created',
          refreshEnabled: false,
          metadata: null,
        }),
      );
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    // Recordings are metadata only: a recipient never receives a source path or media file.
    for (const item of snapshot.recordings) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.recordings.findOne({ where: { id: existingId, projectId } }) : null;
      const saved = await this.recordings.save(
        this.recordings.create({
          ...(existing ?? {}),
          projectId,
          name: item.name,
          filename: localFilename(item.filename),
          durationMs: item.durationMs,
          fileSize: item.fileSize,
          sources: item.sources,
        }),
      );
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    // Imported triggers are inert until their destination-specific folder and schedule are reviewed.
    for (const item of snapshot.triggers) {
      const existingId = await this.resolveExistingTrigger(projectId, item.ref);
      const payload = {
        type: item.type as TriggerEntity['type'],
        name: item.name ?? undefined,
        projectId,
        agencyId: item.agencyRef ? this.requiredMapping(ids, item.agencyRef, 'trigger agency') : null,
        agentId: item.agentRef ? this.requiredMapping(ids, item.agentRef, 'trigger agent') : null,
        sourceAgencyId: item.sourceAgencyRef ? this.requiredMapping(ids, item.sourceAgencyRef, 'trigger source agency') : null,
        conversationId: item.conversationRef ? this.requiredMapping(ids, item.conversationRef, 'trigger conversation') : null,
        isActive: false,
        folderPath: item.folderPath ?? null,
        watchForAdditions: item.watchForAdditions,
        watchForModifications: item.watchForModifications,
        filePattern: item.filePattern ?? undefined,
        cronExpression: item.cronExpression ?? undefined,
        timezone: item.timezone ?? undefined,
        resumePrompt: item.resumePrompt ?? undefined,
        runOnce: item.runOnce,
        idleDuration: item.idleDuration ?? null,
      };
      const saved = existingId
        ? await this.triggers.save(Object.assign(await this.triggers.findOneByOrFail({ id: existingId, projectId }), payload))
        : await this.triggers.save(this.triggers.create(payload));
      ids.set(item.ref, saved.id);
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    // Crossing machines never carries permission to apply a proposal automatically.
    for (const item of snapshot.improvements) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.improvements.findOne({ where: { id: existingId, projectId } }) : null;
      const saved = await this.improvements.save(
        this.improvements.create({
          ...(existing ?? {}),
          projectId,
          targetType: item.targetType as never,
          targetId: item.targetRef ? this.requiredMapping(ids, item.targetRef, 'improvement target') : null,
          title: item.title,
          rationale: item.rationale ?? null,
          proposedChange: item.proposedChange ?? null,
          validationPlan: item.validationPlan ?? null,
          riskAssessment: item.riskAssessment ?? null,
          status: ImprovementProposalStatus.PENDING,
          metadata: { sharedImport: { sourceRef: item.ref, originalStatus: item.status, requiresReview: true } },
        }),
      );
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: item.ref, localId: saved.id, remoteRef: item.ref });
    }
    await this.projects.update(projectId, {
      name: snapshot.meta.name,
      emoji: snapshot.meta.emoji ?? null,
      description: snapshot.meta.description ?? null,
      visibility: snapshot.meta.visibility,
      linkedAgentIds: snapshot.meta.linkedAgentRefs.map((ref) => this.requiredMapping(ids, ref, 'linked agent')),
      linkedAgencyIds: agencyIds,
      linkedAgencyId: agencyIds[0] ?? null,
      remoteVersion: snapshot.meta.remoteVersion ?? project.remoteVersion,
      gitOrigins: snapshot.meta.gitOrigins ?? [],
      lastSyncedAt: new Date(),
      lastSyncStatus: ProjectSyncStatus.SUCCESS,
      lastSyncError: null,
      pendingSyncPush: false,
    });
    const updated = await this.projects.findById(projectId);
    if (!updated) throw new NotFoundException(`Project not found after snapshot import: ${projectId}`);
    return updated;
  }

  private async importConversation(projectId: string, source: ProjectSnapshot['conversations']['items'][number], ids: Map<string, string>) {
    const targetId = source.targetRef ? (ids.get(source.targetRef) ?? null) : null;
    const existingId = await this.refs.resolveMappedLocalId(projectId, source.ref);
    const payload = {
      title: source.title,
      kind: source.kind,
      surface: source.surface,
      targetId,
      targetName: source.targetName ?? null,
      projectId,
      pinned: source.pinned ?? false,
    };
    const conversation = existingId
      ? await this.conversations.updateConversation(existingId as UUID, payload)
      : await this.conversations.createConversation(payload);
    ids.set(source.ref, conversation.id);
    await this.refs.registerMapping({ projectId, entityType: 'conversation', harnessRef: source.ref, localId: conversation.id, remoteRef: source.ref });
    if (existingId) await this.messages.delete({ conversationId: conversation.id as UUID });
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

  private async resolveExistingAgent(projectId: string, ref: string): Promise<string | null> {
    const id = await this.refs.resolveMappedLocalId(projectId, ref);
    if (!id) return null;
    try {
      const agent = await this.agents.findAgentById(id as UUID);
      return agent.scopeProjectId === projectId ? agent.id : null;
    } catch {
      return null;
    }
  }

  private async resolveExistingAgency(projectId: string, ref: string): Promise<string | null> {
    const id = await this.refs.resolveMappedLocalId(projectId, ref);
    if (!id) return null;
    try {
      const agency = await this.agencies.findById(id as UUID);
      return agency.projectId === projectId ? agency.id : null;
    } catch {
      return null;
    }
  }

  private async resolveExistingStep(projectId: string, ref: string, agencyId: string): Promise<string | null> {
    const id = await this.refs.resolveMappedLocalId(projectId, ref);
    if (!id) return null;
    const step = await this.steps.findById(id);
    return step?.agencyId === agencyId ? step.id : null;
  }

  private async resolveExistingTrigger(projectId: string, ref: string): Promise<string | null> {
    const id = await this.refs.resolveMappedLocalId(projectId, ref);
    if (!id) return null;
    const trigger = await this.triggers.findOne({ where: { id, projectId } });
    return trigger?.id ?? null;
  }

  private requiredMapping(ids: Map<string, string>, ref: string, label: string): string {
    const id = ids.get(ref);
    if (!id) throw new NotFoundException(`Imported ${label} mapping is missing: ${ref}`);
    return id;
  }

  private assertAllReferences(snapshot: ProjectSnapshot): void {
    const agencies = new Set(snapshot.harness.agencies.map((item) => item.ref));
    const agents = new Set(snapshot.harness.agents.map((item) => item.ref));
    const mcps = new Set(snapshot.harness.mcps.map((item) => item.ref));
    const skills = new Set(snapshot.harness.skills.map((item) => item.ref));
    const conversations = new Set(snapshot.conversations.items.map((item) => item.ref));
    const tasks = new Set(snapshot.tasks.items.map((item) => item.ref));
    const bundles = new Set(snapshot.workspaces.bundles.map((item) => item.ref));
    const lineages = new Set(snapshot.workspaces.lineages.map((item) => item.ref));
    const revisionSets = new Set(snapshot.workspaces.revisionSets.map((item) => item.ref));
    const revisions = new Set(snapshot.tasks.revisions.map((item) => item.ref));
    for (const ref of snapshot.meta.linkedAgentRefs) {
      if (!agents.has(ref)) throw new NotFoundException(`Snapshot linked agent ref is missing: ${ref}`);
    }
    for (const ref of snapshot.meta.linkedAgencyRefs) {
      if (!agencies.has(ref)) throw new NotFoundException(`Snapshot linked agency ref is missing: ${ref}`);
    }
    for (const agent of snapshot.harness.agents) {
      for (const ref of agent.toolPermissionRefs) {
        throw new NotFoundException(`Snapshot internal tool permission ref is not portable: ${ref}`);
      }
      for (const ref of agent.mcpRefs) if (!mcps.has(ref)) throw new NotFoundException(`Snapshot agent MCP ref is missing: ${ref}`);
      for (const ref of agent.skillRefs) if (!skills.has(ref)) throw new NotFoundException(`Snapshot agent skill ref is missing: ${ref}`);
    }
    for (const agency of snapshot.harness.agencies) {
      const steps = new Set(agency.steps.map((step) => step.ref));
      for (const step of agency.steps) {
        if (step.agentRef && !agents.has(step.agentRef)) throw new NotFoundException(`Snapshot step agent ref is missing: ${step.agentRef}`);
        if (step.subAgencyRef && !agencies.has(step.subAgencyRef)) throw new NotFoundException(`Snapshot step sub-agency ref is missing: ${step.subAgencyRef}`);
        if (step.parentRef && !steps.has(step.parentRef)) throw new NotFoundException(`Snapshot step parent ref is missing: ${step.parentRef}`);
        for (const nextRef of step.allowedNextStepRefs) {
          if (!steps.has(nextRef)) throw new NotFoundException(`Snapshot step route ref is missing: ${nextRef}`);
        }
      }
    }
    for (const conversation of snapshot.conversations.items) {
      if (conversation.targetRef && !agents.has(conversation.targetRef) && !agencies.has(conversation.targetRef))
        throw new NotFoundException(`Snapshot conversation target ref is missing: ${conversation.targetRef}`);
    }
    for (const task of snapshot.tasks.items) {
      if (task.agencyRef && !agencies.has(task.agencyRef)) throw new NotFoundException(`Snapshot task agency ref is missing: ${task.agencyRef}`);
    }
    for (const trace of snapshot.tasks.traces) {
      if (trace.taskRef && !tasks.has(trace.taskRef)) throw new NotFoundException(`Snapshot trace task ref is missing: ${trace.taskRef}`);
      if (trace.conversationRef && !conversations.has(trace.conversationRef))
        throw new NotFoundException(`Snapshot trace conversation ref is missing: ${trace.conversationRef}`);
    }
    for (const revision of snapshot.tasks.revisions) {
      if (!tasks.has(revision.taskRef)) throw new NotFoundException(`Snapshot revision task ref is missing: ${revision.taskRef}`);
      if (revision.revisionSetRef && !revisionSets.has(revision.revisionSetRef)) {
        throw new NotFoundException(`Snapshot revision set ref is missing: ${revision.revisionSetRef}`);
      }
      if (revision.parentRevisionRef && !revisions.has(revision.parentRevisionRef)) {
        throw new NotFoundException(`Snapshot parent revision ref is missing: ${revision.parentRevisionRef}`);
      }
    }
    for (const comment of snapshot.tasks.comments) {
      if (!tasks.has(comment.taskRef)) throw new NotFoundException(`Snapshot comment task ref is missing: ${comment.taskRef}`);
    }
    for (const trigger of snapshot.triggers) {
      if (trigger.agencyRef && !agencies.has(trigger.agencyRef)) throw new NotFoundException(`Snapshot trigger agency ref is missing: ${trigger.agencyRef}`);
      if (trigger.sourceAgencyRef && !agencies.has(trigger.sourceAgencyRef))
        throw new NotFoundException(`Snapshot trigger source agency ref is missing: ${trigger.sourceAgencyRef}`);
      if (trigger.agentRef && !agents.has(trigger.agentRef)) throw new NotFoundException(`Snapshot trigger agent ref is missing: ${trigger.agentRef}`);
      if (trigger.conversationRef && !conversations.has(trigger.conversationRef))
        throw new NotFoundException(`Snapshot trigger conversation ref is missing: ${trigger.conversationRef}`);
    }
    for (const improvement of snapshot.improvements) {
      if (improvement.targetRef && !agents.has(improvement.targetRef) && !agencies.has(improvement.targetRef)) {
        throw new NotFoundException(`Snapshot improvement target ref is missing: ${improvement.targetRef}`);
      }
    }
    for (const bundle of snapshot.workspaces.bundles) {
      if (bundle.rootTaskRef && !tasks.has(bundle.rootTaskRef)) throw new NotFoundException(`Snapshot workspace task ref is missing: ${bundle.rootTaskRef}`);
      if (bundle.rootConversationRef && !conversations.has(bundle.rootConversationRef)) {
        throw new NotFoundException(`Snapshot workspace conversation ref is missing: ${bundle.rootConversationRef}`);
      }
    }
    for (const lineage of snapshot.workspaces.lineages) {
      if (!bundles.has(lineage.bundleRef)) throw new NotFoundException(`Snapshot workspace bundle ref is missing: ${lineage.bundleRef}`);
      if (lineage.rootTaskRef && !tasks.has(lineage.rootTaskRef)) throw new NotFoundException(`Snapshot lineage task ref is missing: ${lineage.rootTaskRef}`);
      if (lineage.rootConversationRef && !conversations.has(lineage.rootConversationRef)) {
        throw new NotFoundException(`Snapshot lineage conversation ref is missing: ${lineage.rootConversationRef}`);
      }
      if (lineage.parentLineageRef && !lineages.has(lineage.parentLineageRef)) {
        throw new NotFoundException(`Snapshot parent lineage ref is missing: ${lineage.parentLineageRef}`);
      }
      if (lineage.forkedFromRevisionRef && !revisions.has(lineage.forkedFromRevisionRef)) {
        throw new NotFoundException(`Snapshot lineage fork revision ref is missing: ${lineage.forkedFromRevisionRef}`);
      }
      if (lineage.promotedRevisionRef && !revisions.has(lineage.promotedRevisionRef)) {
        throw new NotFoundException(`Snapshot lineage promoted revision ref is missing: ${lineage.promotedRevisionRef}`);
      }
    }
    for (const revisionSet of snapshot.workspaces.revisionSets) {
      if (!tasks.has(revisionSet.taskRef)) throw new NotFoundException(`Snapshot revision set task ref is missing: ${revisionSet.taskRef}`);
      if (!bundles.has(revisionSet.bundleRef)) throw new NotFoundException(`Snapshot revision set bundle ref is missing: ${revisionSet.bundleRef}`);
    }
    for (const promotion of snapshot.workspaces.promotions) {
      if (!bundles.has(promotion.bundleRef)) throw new NotFoundException(`Snapshot promotion bundle ref is missing: ${promotion.bundleRef}`);
      if (!revisionSets.has(promotion.revisionSetRef)) {
        throw new NotFoundException(`Snapshot promotion revision set ref is missing: ${promotion.revisionSetRef}`);
      }
      for (const member of promotion.members) {
        if (!lineages.has(member.lineageRef)) throw new NotFoundException(`Snapshot promotion lineage ref is missing: ${member.lineageRef}`);
        if (!revisions.has(member.revisionRef)) throw new NotFoundException(`Snapshot promotion revision ref is missing: ${member.revisionRef}`);
      }
    }
  }
}

function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}
