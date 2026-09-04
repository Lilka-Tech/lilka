import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/domain/repositories/agency-version.repository';
import { CreateVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/create-version.use-case';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { CreateMemoryUseCase } from '@/server/lilka/memories/domain/use-cases/create-memory.use-case';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { NativePluginService } from '@/server/lilka/plugins/domain/services/native-plugin.service';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CustomToolApprovalEntity, CustomToolPackEntity, CustomToolRevisionEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import type { ToolArtifactV1 } from '@/server/shared/schemas/custom-tool.schema';
import { type ProjectSnapshot, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import type { MessageContentPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectSnapshotUnitOfWorkContract } from '../contracts/project-snapshot-unit-of-work.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';
import { resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';

/** Imports V4/V5 as project-owned resources while preserving local credentials. */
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
    @InjectRepository(RecordingEntity) private readonly recordings: Repository<RecordingEntity>,
    @InjectRepository(TriggerEntity) private readonly triggers: Repository<TriggerEntity>,
    @InjectRepository(ImprovementProposalEntity) private readonly improvements: Repository<ImprovementProposalEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(TaskCommentEntity) private readonly comments: Repository<TaskCommentEntity>,
    @InjectRepository(ExecutionTraceEntity) private readonly traces: Repository<ExecutionTraceEntity>,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    @Optional() private readonly createAgencyVersion?: CreateVersionUseCase,
    @Optional() private readonly unitOfWork?: ProjectSnapshotUnitOfWorkContract,
    @Optional() private readonly agencyVersions?: AgencyVersionRepository,
    @Optional() private readonly models?: ModelsRepository,
    @Optional() private readonly providers?: ProvidersRepository,
    @Optional() private readonly plugins?: NativePluginService,
    @Optional() @InjectRepository(ToolEntity) private readonly customTools?: Repository<ToolEntity>,
    @Optional() @InjectRepository(ToolGroupEntity) private readonly toolGroups?: Repository<ToolGroupEntity>,
    @Optional() @InjectRepository(CustomToolRevisionEntity) private readonly customToolRevisions?: Repository<CustomToolRevisionEntity>,
    @Optional() @InjectRepository(CustomToolPackEntity) private readonly customToolPacks?: Repository<CustomToolPackEntity>,
    @Optional() @InjectRepository(CustomToolApprovalEntity) private readonly customToolApprovals?: Repository<CustomToolApprovalEntity>,
  ) {}

  async execute(projectId: string, input: ProjectSnapshot, options: { reviewedHarness?: boolean } = {}): Promise<ProjectEntity> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    const snapshot = ProjectSnapshotSchema.parse(input);
    this.assertAllReferences(snapshot);
    if (!this.unitOfWork) {
      // Kept only for isolated legacy unit tests that construct the use case by
      // hand. Nest always provides the real TypeORM unit of work.
      return this.applyValidatedSnapshot(projectId, snapshot, project, options);
    }
    return this.unitOfWork.run(this, (transactional) => transactional.applyValidatedSnapshot(projectId, snapshot, project, options));
  }

  private async applyValidatedSnapshot(
    projectId: string,
    snapshot: ProjectSnapshot,
    project: ProjectEntity,
    options: { reviewedHarness?: boolean },
  ): Promise<ProjectEntity> {
    await this.projects.update(projectId, { lastSyncStatus: ProjectSyncStatus.SYNCING, lastSyncError: null });
    const ids = new Map<string, string>();
    const resolvedToolRefs = new Set<string>();
    const newAgencyIds = new Set<string>();
    const providersRepository = this.providers;
    const modelsRepository = this.models;
    if ((snapshot.harness.providers.length || snapshot.harness.models.length) && (!providersRepository || !modelsRepository)) {
      throw new NotFoundException('Provider/model repositories are unavailable for Harness v4 import');
    }
    if (
      (snapshot.harness.tools.length || snapshot.harness.toolPacks.length) &&
      (!this.customTools || !this.toolGroups || !this.customToolRevisions || !this.customToolPacks)
    )
      throw new NotFoundException('Custom tool repositories are unavailable for Harness import');
    const customTools = this.customTools;
    const customToolRevisions = this.customToolRevisions;
    const customToolPacks = this.customToolPacks;
    const customToolGroup = await this.toolGroups?.findOneBy({ slug: 'custom_tools' });
    for (const item of snapshot.harness.tools) {
      const artifact: ToolArtifactV1 | null = item.delivery === 'embedded' ? item.artifact : null;
      const reference = item.delivery === 'marketplace' ? item : null;
      const ref = artifact?.ref ?? reference!.ref;
      const existing = await customTools!.findOneBy({ projectId, ref });
      const runtimeName = artifact?.runtimeName ?? reference!.runtimeName;
      const collision = await customTools!.findOneBy({ projectId, runtimeName });
      if (collision && collision.ref !== ref) throw new BadRequestException(`Custom tool runtime name conflict: ${runtimeName}`);
      const digest = artifact ? customToolDigest(artifact) : reference!.digest;
      const version = artifact?.version ?? reference!.version;
      if (existing && existing.version === version && existing.digest && existing.digest !== digest) {
        throw new BadRequestException(`Custom tool digest conflict for immutable version: ${ref}`);
      }
      const permissions = artifact?.permissions ?? reference!.permissions;
      const compatibility = artifact?.compatibility ?? reference!.compatibility;
      const requiredSecrets = permissions.secrets;
      const requiresMcp = artifact?.executor.type === 'mcp';
      const saved = await customTools!.save(
        customTools!.create({
          ...(existing ?? {}),
          name: runtimeName,
          displayName: artifact?.name ?? reference?.name,
          runtimeName,
          description: artifact?.description ?? reference!.description,
          source: item.delivery === 'embedded' ? 'custom' : 'marketplace',
          parametersSchema: artifact?.inputSchema ?? { type: 'object', properties: {} },
          outputSchema: artifact?.outputSchema ?? null,
          groupId: customToolGroup?.id ?? null,
          kind: 'custom',
          projectId,
          ref,
          executor: artifact?.executor ?? null,
          permissionManifest: permissions,
          compatibility,
          version,
          digest,
          status:
            item.delivery === 'marketplace'
              ? reference!.catalog === 'paid'
                ? 'entitlement-required'
                : 'configuration-required'
              : requiredSecrets.length || requiresMcp
                ? 'configuration-required'
                : options.reviewedHarness
                  ? 'ready'
                  : 'disabled',
          origin:
            item.delivery === 'marketplace'
              ? { type: 'marketplace', catalog: reference!.catalog, listingId: reference!.listingId, digest: reference!.digest }
              : { type: 'local' },
          packRef: reference?.packRef ?? null,
        }),
      );
      ids.set(ref, saved.id);
      if (saved.status === 'ready') resolvedToolRefs.add(ref);
      if (artifact) {
        await customToolRevisions!.upsert({ projectId, toolRef: ref, version: artifact.version, digest, artifact: artifact as never }, [
          'projectId',
          'toolRef',
          'version',
          'digest',
        ]);
      }
      if (saved.status === 'ready' && options.reviewedHarness && this.customToolApprovals) {
        await this.customToolApprovals.upsert({ projectId, toolRef: ref, version, digest, permissions: permissions as never, approvedAt: new Date() }, [
          'projectId',
          'toolRef',
          'version',
          'digest',
        ]);
      }
      await this.refs.registerMapping({ projectId, entityType: 'tool', harnessRef: ref, localId: saved.id, remoteRef: ref });
    }
    for (const item of snapshot.harness.toolPacks) {
      const ref = item.delivery === 'embedded' ? item.artifact.ref : item.ref;
      const version = item.delivery === 'embedded' ? item.artifact.version : item.version;
      const digest = item.delivery === 'embedded' ? customToolDigest(item.artifact) : item.digest;
      const existing = await customToolPacks!.findOneBy({ projectId, ref });
      if (existing?.version === version && existing.digest !== digest) throw new BadRequestException(`Custom tool pack digest conflict: ${ref}`);
      await customToolPacks!.save(
        customToolPacks!.create({
          ...(existing ?? {}),
          projectId,
          ref,
          name: item.delivery === 'embedded' ? item.artifact.name : item.name,
          description: item.delivery === 'embedded' ? item.artifact.description : item.description,
          version,
          digest,
          artifact: item.delivery === 'embedded' ? item.artifact : null,
          status: item.delivery === 'embedded' && options.reviewedHarness ? 'ready' : 'configuration-required',
          origin:
            item.delivery === 'marketplace'
              ? { type: 'marketplace', catalog: item.catalog, listingId: item.listingId, digest: item.digest }
              : { type: 'local' },
        }),
      );
    }
    for (const item of snapshot.harness.providers) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await providersRepository?.findById(existingId) : null;
      const authFields = item.authFields.map((field) => {
        const configured = existing?.authFields?.find((candidate) => candidate.target === field.target && candidate.name === field.name);
        return { ...field, target: field.target as AuthFieldTarget, prefix: field.prefix ?? undefined, value: configured?.value ?? '' };
      });
      if (existing) {
        await providersRepository?.update(existing.id, {
          name: item.name,
          baseUrl: item.baseUrl,
          billingMode: item.billingMode,
          authFields,
          configurationRequired: !existing.apiKey && !authFields.some((field) => field.value),
        });
        ids.set(item.ref, existing.id);
      } else {
        if (!providersRepository) throw new NotFoundException('Provider repository is unavailable for Harness v4 import');
        const created = await providersRepository.create({
          name: item.name,
          baseUrl: item.baseUrl,
          authFields,
          billingMode: item.billingMode,
          configurationRequired: true,
        });
        ids.set(item.ref, created.id);
      }
      await this.refs.registerMapping({
        projectId,
        entityType: 'provider',
        harnessRef: item.ref,
        localId: this.requiredMapping(ids, item.ref, 'provider'),
        remoteRef: item.ref,
      });
    }
    for (const item of snapshot.harness.models) {
      const providerId = this.requiredMapping(ids, item.providerRef, 'model provider');
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await modelsRepository?.findById(existingId) : null;
      const payload = {
        name: item.name,
        supportsTools: item.supportsTools,
        supportsStreaming: item.supportsStreaming,
        contextWindow: item.contextWindow ?? undefined,
        inputModalities: item.inputModalities,
        outputModalities: item.outputModalities,
        openRouterId: item.remoteId ?? undefined,
        pricePerMTokensIn: item.pricePerMTokensIn ?? undefined,
        pricePerMTokensOut: item.pricePerMTokensOut ?? undefined,
        pricePerMTokensCachedIn: item.pricePerMTokensCachedIn ?? undefined,
      };
      if (existing) {
        await modelsRepository?.update(existing.id, payload);
        ids.set(item.ref, existing.id);
      } else {
        if (!modelsRepository) throw new NotFoundException('Model repository is unavailable for Harness v4 import');
        const created = await modelsRepository.create({ providerId, ...payload });
        ids.set(item.ref, created.id);
      }
      await this.refs.registerMapping({
        projectId,
        entityType: 'model',
        harnessRef: item.ref,
        localId: this.requiredMapping(ids, item.ref, 'model'),
        remoteRef: item.ref,
      });
    }
    for (const item of snapshot.harness.agents) {
      const existingId = await this.resolveExistingAgent(projectId, item.ref);
      const projectAgents =
        typeof this.agents.findByProjectId === 'function' ? await this.agents.findByProjectId(projectId as UUID) : [];
      const uniqueName = resolveUniqueResourceName(item.name, projectAgents, { projectName: project.name, excludedId: existingId ?? undefined });
      const payload = {
        name: uniqueName,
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
        model: item.modelRef ? ({ id: this.requiredMapping(ids, item.modelRef, 'agent model') } as never) : null,
      };
      const created = existingId ? await this.agents.updateAgent(existingId as UUID, payload) : await this.agents.createAgent(payload);
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({ projectId, entityType: 'agent', harnessRef: item.ref, localId: created.id, remoteRef: item.ref });
    }
    for (const item of snapshot.harness.commands) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const projectCommands = await this.commands.findAllCommands(projectId);
      const uniqueName = resolveUniqueResourceName(item.name, projectCommands, { projectName: project.name, excludedId: existingId ?? undefined });
      const payload = {
        projectId: projectId as UUID,
        name: uniqueName,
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
        ...item.toolPermissionRefs.flatMap((ref) => {
          const toolId = ids.get(ref);
          return toolId && resolvedToolRefs.has(ref) ? [{ kind: ToolCallPermissionKind.TOOL, toolId }] : [];
        }),
        ...item.mcpRefs.flatMap((ref) => {
          const mcpId = ids.get(ref);
          return mcpId ? [{ kind: ToolCallPermissionKind.MCP, mcpId }] : [];
        }),
        ...item.skillRefs.flatMap((ref) => {
          const skillId = ids.get(ref);
          return skillId ? [{ kind: ToolCallPermissionKind.SKILL, skillId }] : [];
        }),
      ];
      await this.agents.updateAgent(agentId as UUID, { toolCallPermissions: toolCallPermissions as never });
    }
    if (this.plugins) await this.plugins.applyPortableRequirements(projectId, snapshot.harness.plugins, ids);
    const agencyIds: string[] = [];
    for (const item of snapshot.harness.agencies) {
      const existingId = await this.resolveExistingAgency(projectId, item.ref);
      const projectAgencies =
        typeof this.agencies.findByProjectId === 'function' ? await this.agencies.findByProjectId(projectId as UUID) : [];
      const uniqueName = resolveUniqueResourceName(item.name, projectAgencies, { projectName: project.name, excludedId: existingId ?? undefined });
      const payload = {
        name: uniqueName,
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
      await this.agencies.update(agencyId as UUID, {
        entryStepId: agency.entryStepRef ? (this.requiredMapping(stepIds, agency.entryStepRef, 'agency entry step') as UUID) : null,
      });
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
    if (snapshot.memories.profile) {
      await this.memories.upsertProfile({
        scopeType: MemoryScopeType.PROJECT,
        scopeId: projectId as UUID,
        content: snapshot.memories.profile.content,
        active: snapshot.memories.profile.active,
        source: snapshot.memories.profile.source ?? 'harness-import',
        updatedBy: 'harness-import',
      });
    }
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
    for (const item of snapshot.tasks.comments) {
      const taskId = ids.get(item.taskRef);
      if (!taskId) throw new NotFoundException(`Imported comment task mapping is missing: ${item.taskRef}`);
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.comments.findOne({ where: { id: existingId, taskId } }) : null;
      const saved = await this.comments.save(
        this.comments.create({
          ...(existing ?? {}),
          taskId,
          stepId: item.stepRef ? this.requiredMapping(ids, item.stepRef, 'comment step') : null,
          attempt: item.attempt ?? null,
          authorType: item.authorType as never,
          authorName: item.authorName ?? null,
          body: item.body,
          evidence: item.evidence as never,
          executionScope: item.executionScope
            ? {
                agencyId: item.executionScope.agencyRef ? this.requiredMapping(ids, item.executionScope.agencyRef, 'comment scope agency') : null,
                stepVisitId: item.executionScope.stepVisitId,
                invocationPath: item.executionScope.invocationPath.map((scope) => ({
                  agencyId: this.requiredMapping(ids, scope.agencyRef, 'comment invocation agency'),
                  agencyName: scope.agencyName,
                  wrapperStepId: this.requiredMapping(ids, scope.wrapperStepRef, 'comment invocation wrapper'),
                  wrapperStepName: scope.wrapperStepName,
                  wrapperVisitId: scope.wrapperVisitId,
                  wrapperAttempt: scope.wrapperAttempt,
                })),
              }
            : null,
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
    // Desired activation is preserved, but unsafe absolute paths never activate.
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
        isActive: Boolean(options.reviewedHarness) && item.isActive && this.isLocallySafeTrigger(item),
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
      useRtk: snapshot.meta.useRtk,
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

  private isLocallySafeTrigger(item: ProjectSnapshot['triggers'][number]): boolean {
    const path = item.folderPath ?? item.filePattern;
    if (path && (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.split(/[\\/]/).includes('..'))) return false;
    if (item.cronExpression && !item.timezone) return false;
    return true;
  }

  private assertAllReferences(snapshot: ProjectSnapshot): void {
    const agencies = new Set(snapshot.harness.agencies.map((item) => item.ref));
    const agents = new Set(snapshot.harness.agents.map((item) => item.ref));
    const mcps = new Set(snapshot.harness.mcps.map((item) => item.ref));
    const skills = new Set(snapshot.harness.skills.map((item) => item.ref));
    const conversations = new Set(snapshot.conversations.items.map((item) => item.ref));
    const providers = new Set(snapshot.harness.providers.map((item) => item.ref));
    const models = new Set(snapshot.harness.models.map((item) => item.ref));
    const tasks = new Set(snapshot.tasks.items.map((item) => item.ref));
    const tools = new Set(snapshot.harness.tools.map((item) => (item.delivery === 'embedded' ? item.artifact.ref : item.ref)));
    const allSteps = new Set(snapshot.harness.agencies.flatMap((agency) => agency.steps.map((step) => step.ref)));
    this.assertAcyclicSubAgencies(snapshot);
    for (const ref of snapshot.meta.linkedAgentRefs) {
      if (!agents.has(ref)) throw new NotFoundException(`Snapshot linked agent ref is missing: ${ref}`);
    }
    for (const ref of snapshot.meta.linkedAgencyRefs) {
      if (!agencies.has(ref)) throw new NotFoundException(`Snapshot linked agency ref is missing: ${ref}`);
    }
    for (const agent of snapshot.harness.agents) {
      if (agent.modelRef && !models.has(agent.modelRef)) throw new NotFoundException(`Snapshot agent model ref is missing: ${agent.modelRef}`);
      for (const ref of agent.toolPermissionRefs) {
        if (!tools.has(ref)) throw new NotFoundException(`Snapshot internal tool permission ref is not portable: ${ref}`);
      }
      for (const ref of agent.mcpRefs) if (!mcps.has(ref)) throw new NotFoundException(`Snapshot agent MCP ref is missing: ${ref}`);
      for (const ref of agent.skillRefs) if (!skills.has(ref)) throw new NotFoundException(`Snapshot agent skill ref is missing: ${ref}`);
    }
    for (const model of snapshot.harness.models) {
      if (!providers.has(model.providerRef)) throw new NotFoundException(`Snapshot model provider ref is missing: ${model.providerRef}`);
    }
    for (const agency of snapshot.harness.agencies) {
      const steps = new Set(agency.steps.map((step) => step.ref));
      const parallelParents = new Set(agency.steps.flatMap((step) => (step.parentRef ? [step.parentRef] : [])));
      if (agency.entryStepRef && !steps.has(agency.entryStepRef)) throw new NotFoundException(`Snapshot agency entry ref is missing: ${agency.entryStepRef}`);
      for (const step of agency.steps) {
        if (step.agentRef && !agents.has(step.agentRef)) throw new NotFoundException(`Snapshot step agent ref is missing: ${step.agentRef}`);
        if (step.subAgencyRef && !agencies.has(step.subAgencyRef)) throw new NotFoundException(`Snapshot step sub-agency ref is missing: ${step.subAgencyRef}`);
        if (step.parentRef && !steps.has(step.parentRef)) throw new NotFoundException(`Snapshot step parent ref is missing: ${step.parentRef}`);
        for (const nextRef of step.allowedNextStepRefs) {
          if (!steps.has(nextRef)) throw new NotFoundException(`Snapshot step route ref is missing: ${nextRef}`);
        }
        if (step.parentRef && step.allowedNextStepRefs.length > 0) {
          throw new NotFoundException(`Snapshot parallel branch cannot own routes: ${step.ref}`);
        }
        if (!step.parentRef && (step.subAgencyRef || parallelParents.has(step.ref)) && step.allowedNextStepRefs.length !== 1) {
          throw new NotFoundException(`Snapshot aggregator step must have exactly one route: ${step.ref}`);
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
    for (const comment of snapshot.tasks.comments) {
      if (!tasks.has(comment.taskRef)) throw new NotFoundException(`Snapshot comment task ref is missing: ${comment.taskRef}`);
      if (comment.stepRef && !allSteps.has(comment.stepRef)) throw new NotFoundException(`Snapshot comment step ref is missing: ${comment.stepRef}`);
      if (comment.executionScope?.agencyRef && !agencies.has(comment.executionScope.agencyRef))
        throw new NotFoundException(`Snapshot comment scope agency ref is missing: ${comment.executionScope.agencyRef}`);
      for (const scope of comment.executionScope?.invocationPath ?? []) {
        if (!agencies.has(scope.agencyRef)) throw new NotFoundException(`Snapshot comment invocation agency ref is missing: ${scope.agencyRef}`);
        if (!allSteps.has(scope.wrapperStepRef)) throw new NotFoundException(`Snapshot comment invocation wrapper ref is missing: ${scope.wrapperStepRef}`);
      }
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
  }

  private assertAcyclicSubAgencies(snapshot: ProjectSnapshot): void {
    const edges = new Map(
      snapshot.harness.agencies.map((agency) => [agency.ref, agency.steps.flatMap((step) => (step.subAgencyRef ? [step.subAgencyRef] : []))]),
    );
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (agencyRef: string): void => {
      if (visiting.has(agencyRef)) throw new BadRequestException('Snapshot sub-agency relationships contain a cycle');
      if (visited.has(agencyRef)) return;
      visiting.add(agencyRef);
      for (const subAgencyRef of edges.get(agencyRef) ?? []) visit(subAgencyRef);
      visiting.delete(agencyRef);
      visited.add(agencyRef);
    };

    for (const agencyRef of edges.keys()) visit(agencyRef);
  }
}

function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}
