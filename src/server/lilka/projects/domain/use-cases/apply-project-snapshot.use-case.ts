import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AcpRegistryBindingsService } from '@/server/lilka/acps/domain/services/acp-registry-bindings.service';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { CreateVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/create-version.use-case';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { GuideService } from '@/server/lilka/guides/application/guide.service';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { skillStorageKey } from '@/server/lilka/skills/domain/services/skill-storage-root';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { BehaviorHookService } from '@/server/lilka/system-behaviors/application/services/behavior-hook.service';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CustomToolApprovalEntity, CustomToolPackEntity, CustomToolRevisionEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolGroupEntity } from '@/server/lilka/tools/domain/entities/tool-group.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import type { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import type { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import { type HarnessRefType, parseHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { COGNITIVE_REF_TYPES, portableCognitiveEngines } from '@/server/shared/portable/cognitive-policy.schema';
import { mapConversationProcessingReferences } from '@/server/shared/portable/conversation-processing.schema';
import type { ToolArtifactV1 } from '@/server/shared/schemas/custom-tool.schema';
import { type ProjectSnapshot, ProjectSnapshotSchema, snapshotExecutionBackendRef } from '@/server/shared/schemas/project-snapshot.schema';
import { ConversationProcessingPolicySchema } from '@/server/shared/types/conversation-processing';
import type { BehaviorHookKey } from '@/server/shared/types/lifecycle-hook';
import type { MessageContentPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectSnapshotUnitOfWorkContract } from '../contracts/project-snapshot-unit-of-work.contract';
import type { ProjectEntity } from '../entities/project.entity';
import { ProjectRepository } from '../repositories/project.repository';
import { ProjectWorkspaceSnapshotRepository } from '../repositories/project-workspace-snapshot.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';

export type ProjectSnapshotApplyOptions = {
  reviewedHarness?: boolean;
  acpBindings?: Record<string, string>;
  decisionBindings?: Record<string, string>;
  portableDeletions?: Array<{ kind: string; ref: string }>;
};

/** Imports V4/V5 as project-owned resources while preserving local credentials. */
@Injectable()
export class ApplyProjectSnapshotUseCase {
  constructor(
    @InjectPinoLogger(ApplyProjectSnapshotUseCase.name) readonly _logger: PinoLogger,
    private readonly projects: ProjectRepository,
    private readonly agents: AgentRepository,
    private readonly agencies: AgencyRepository,
    private readonly steps: StepRepository,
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
    @Optional() @Inject(AgencyVersionRepository) private readonly agencyVersions?: AgencyVersionRepository,
    @Optional() private readonly models?: ModelsRepository,
    @Optional() private readonly providers?: ProvidersRepository,
    @Optional() private readonly plugins?: NativePluginService,
    @Optional() @InjectRepository(ToolEntity) private readonly customTools?: Repository<ToolEntity>,
    @Optional() @InjectRepository(ToolGroupEntity) private readonly toolGroups?: Repository<ToolGroupEntity>,
    @Optional() @InjectRepository(CustomToolRevisionEntity) private readonly customToolRevisions?: Repository<CustomToolRevisionEntity>,
    @Optional() @InjectRepository(CustomToolPackEntity) private readonly customToolPacks?: Repository<CustomToolPackEntity>,
    @Optional() @InjectRepository(CustomToolApprovalEntity) private readonly customToolApprovals?: Repository<CustomToolApprovalEntity>,
    @Optional() private readonly workspaceSnapshots?: ProjectWorkspaceSnapshotRepository,
    @Optional() @InjectRepository(AcpProviderEntity) private readonly acpProviders?: Repository<AcpProviderEntity>,
    @Optional() private readonly registryBindings?: AcpRegistryBindingsService,
    @Optional() @InjectRepository(SystemBehaviorSettingEntity) private readonly behaviorSettings?: Repository<SystemBehaviorSettingEntity>,
    @Optional() @InjectRepository(BehaviorHookBindingEntity) private readonly behaviorHookBindings?: Repository<BehaviorHookBindingEntity>,
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly behaviorHooks?: BehaviorHookService,
    @Optional() private readonly guides?: GuideService,
    @Optional() private readonly skillMutations?: SkillMutationService,
    @Optional() @InjectRepository(DecisionModelEntity) private readonly decisionModels?: Repository<DecisionModelEntity>,
    @Optional() private readonly deleteAgent?: DeleteAgentUseCase,
    @Optional() private readonly deleteAgency?: DeleteAgencyUseCase,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
    @Optional() @Inject(AgentKnowledgeLabBindingService) private readonly knowledgeBindings?: AgentKnowledgeLabBindingService,
  ) {}

  async execute(projectId: string, input: ProjectSnapshot, options: ProjectSnapshotApplyOptions = {}): Promise<ProjectEntity> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    const snapshot = ProjectSnapshotSchema.parse(input);
    this.warnLegacyNativeMemories(snapshot);
    this.assertAllReferences(snapshot);
    const preparedSkills = await this.prepareSkillImports(projectId, project, snapshot);
    if (!this.unitOfWork) {
      // Kept only for isolated legacy unit tests that construct the use case by
      // hand. Nest always provides the real TypeORM unit of work.
      return this.applyValidatedSnapshot(projectId, snapshot, project, options, preparedSkills.names);
    }
    const apply = () =>
      this.unitOfWork!.run(this, (transactional) => transactional.applyValidatedSnapshot(projectId, snapshot, project, options, preparedSkills.names));
    return this.skillMutations ? this.skillMutations.withSnapshotFilesystem(preparedSkills.changes, apply) : apply();
  }

  private async resolveKnowledgeLabBindings(
    projectId: string,
    refs: string[],
    existing: Array<{
      labId: string;
      lab?: { projectId: string; isDefault: boolean };
    }>,
  ): Promise<string[]> {
    if (!this.knowledgePortable || !this.knowledgeBindings) throw new BadRequestException('Knowledge sharing services are unavailable');
    const shared = await this.knowledgePortable.resolvePortableLabRefs(projectId, refs);
    // Personal/default knowledge is installation-owned. Shared agent edits cannot clear those local bindings.
    const privateLabIds = existing.filter((binding) => binding.lab?.projectId === projectId && binding.lab.isDefault).map((binding) => binding.labId);
    return [...new Set([...shared, ...privateLabIds])];
  }

  private async applyValidatedSnapshot(
    projectId: string,
    snapshot: ProjectSnapshot,
    project: ProjectEntity,
    options: ProjectSnapshotApplyOptions,
    preparedSkillNames: Map<string, string>,
  ): Promise<ProjectEntity> {
    const acpBindings = await this.resolveAcpBindings(projectId, snapshot, options.acpBindings ?? {});
    const decisionBindings = await this.resolveCognitiveDecisionBindings(projectId, snapshot, options.decisionBindings ?? {});
    await this.projects.update(projectId, {
      lastSyncStatus: ProjectSyncStatus.SYNCING,
      lastSyncError: null,
    });
    const ids = new Map<string, string>();
    for (const [ref, id] of [...acpBindings, ...decisionBindings]) ids.set(ref, id);
    if (snapshot.harness.modelRequirements?.length) {
      const localModels = (await this.models?.findAll()) ?? [];
      for (const requirement of snapshot.harness.modelRequirements) {
        if (snapshot.harness.models.some((model) => model.ref === requirement.ref)) continue;
        const mappedId = await this.refs.resolveMappedLocalId(projectId, requirement.ref);
        const candidates = localModels.filter(
          (model) =>
            model.provider?.name === requirement.providerName &&
            (requirement.remoteId ? model.openRouterId === requirement.remoteId : model.name === requirement.name),
        );
        const model = candidates.find((candidate) => candidate.id === mappedId) ?? (candidates.length === 1 ? candidates[0] : null);
        if (!model) throw new BadRequestException(`Configure a unique local model for ${requirement.providerName}/${requirement.name}`);
        ids.set(requirement.ref, model.id);
        await this.refs.registerMapping({
          projectId,
          entityType: 'model',
          harnessRef: requirement.ref,
          localId: model.id,
          remoteRef: requirement.ref,
        });
      }
    }
    const resolvedToolRefs = new Set<string>();
    for (const requirement of snapshot.harness.builtinToolRequirements ?? []) {
      const tool = await this.customTools?.findOneBy({
        name: requirement.name,
        kind: 'builtin',
      });
      if (!tool) throw new BadRequestException(`Required built-in tool is unavailable: ${requirement.name}`);
      ids.set(requirement.ref, tool.id);
      resolvedToolRefs.add(requirement.ref);
    }
    const newAgencyIds = new Set<string>();
    if (
      (snapshot.workspaces.bundles.length ||
        snapshot.workspaces.lineages.length ||
        snapshot.workspaces.revisionSets.length ||
        snapshot.workspaces.promotions.length) &&
      !this.workspaceSnapshots
    ) {
      throw new NotFoundException('Workspace repository is unavailable for Harness v8 import');
    }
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
    const customToolGroup = await this.toolGroups?.findOneBy({
      slug: 'custom_tools',
    });
    for (const [ref, localId] of acpBindings)
      await this.refs.registerMapping({
        projectId,
        entityType: 'acp-provider',
        harnessRef: ref,
        localId,
        remoteRef: ref,
      });
    for (const [ref, localId] of decisionBindings)
      await this.refs.registerMapping({
        projectId,
        entityType: 'decision-model',
        harnessRef: ref,
        localId,
        remoteRef: ref,
      });
    for (const item of snapshot.harness.tools) {
      const artifact: ToolArtifactV1 | null = item.delivery === 'embedded' ? item.artifact : null;
      const reference = item.delivery === 'marketplace' ? item : null;
      const ref = artifact?.ref ?? reference!.ref;
      const existing = await customTools!.findOneBy({ projectId, ref });
      const runtimeName = artifact?.runtimeName ?? reference!.runtimeName;
      const collision = await customTools!.findOneBy({
        projectId,
        runtimeName,
      });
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
          parametersSchema: artifact?.inputSchema ?? {
            type: 'object',
            properties: {},
          },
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
              ? {
                  type: 'marketplace',
                  catalog: reference!.catalog,
                  listingId: reference!.listingId,
                  digest: reference!.digest,
                }
              : { type: 'local' },
          packRef: reference?.packRef ?? null,
        }),
      );
      ids.set(ref, saved.id);
      // Keep declared grants; runtime still enforces configuration and entitlement readiness.
      if (saved.status === 'ready' || options.reviewedHarness) resolvedToolRefs.add(ref);
      if (artifact) {
        await customToolRevisions!.upsert(
          {
            projectId,
            toolRef: ref,
            version: artifact.version,
            digest,
            artifact: artifact as never,
          },
          ['projectId', 'toolRef', 'version', 'digest'],
        );
      }
      if (artifact && options.reviewedHarness && this.customToolApprovals) {
        await this.customToolApprovals.upsert(
          {
            projectId,
            toolRef: ref,
            version,
            digest,
            permissions: permissions as never,
            approvedAt: new Date(),
          },
          ['projectId', 'toolRef', 'version', 'digest'],
        );
      }
      await this.refs.registerMapping({
        projectId,
        entityType: 'tool',
        harnessRef: ref,
        localId: saved.id,
        remoteRef: ref,
      });
    }
    for (const item of snapshot.harness.toolPacks) {
      const ref = item.delivery === 'embedded' ? item.artifact.ref : item.ref;
      const version = item.delivery === 'embedded' ? item.artifact.version : item.version;
      const digest = item.delivery === 'embedded' ? customToolDigest(item.artifact) : item.digest;
      const existing = await customToolPacks!.findOneBy({ projectId, ref });
      if (existing?.version === version && existing.digest !== digest) throw new BadRequestException(`Custom tool pack digest conflict: ${ref}`);
      const saved = await customToolPacks!.save(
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
              ? {
                  type: 'marketplace',
                  catalog: item.catalog,
                  listingId: item.listingId,
                  digest: item.digest,
                }
              : { type: 'local' },
        }),
      );
      ids.set(ref, saved.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'tool-pack',
        harnessRef: ref,
        localId: saved.id,
        remoteRef: ref,
      });
    }
    for (const item of snapshot.harness.providers) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await providersRepository?.findById(existingId) : null;
      const authFields = item.authFields.map((field) => {
        const configured = existing?.authFields?.find((candidate) => candidate.target === field.target && candidate.name === field.name);
        return {
          ...field,
          target: field.target as AuthFieldTarget,
          prefix: field.prefix ?? undefined,
          value: configured?.value ?? '',
        };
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
        const created = await modelsRepository.create({
          providerId,
          ...payload,
        });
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
    // DecisionModelEntity (System 1) is a global catalog row keyed by backendKind, not a
    // project-scoped harness resource, so it is resolved by backendKind rather than through
    // HarnessRefResolverService. A backendKind with no local row (e.g. importing onto an
    // environment that never seeded it) never assigns a decision model — it just stays null.
    const localDecisionModels = this.decisionModels ? await this.decisionModels.find() : [];
    const localDecisionModelIdByBackendKind = new Map(localDecisionModels.map((model) => [model.backendKind, model.id]));
    const resolveDecisionModelRef = (ref: string | null | undefined): UUID | null => {
      if (!ref) return null;
      const [kind, backendKind] = ref.split(':', 2);
      if (kind !== 'decision-model' || !backendKind) return null;
      return (localDecisionModelIdByBackendKind.get(backendKind as never) as UUID | undefined) ?? null;
    };
    for (const item of snapshot.harness.agents) {
      const existingId = await this.resolveExistingAgent(projectId, item.ref);
      const existingAgent = existingId && item.knowledgeLabRefs !== undefined ? await this.agents.findAgentById(existingId as UUID) : undefined;
      const knowledgeLabIds =
        item.knowledgeLabRefs !== undefined
          ? await this.resolveKnowledgeLabBindings(projectId, item.knowledgeLabRefs, existingAgent?.knowledgeLabBindings ?? [])
          : undefined;
      const projectAgents = typeof this.agents.findByProjectId === 'function' ? await this.agents.findByProjectId(projectId as UUID) : [];
      const uniqueName = resolveUniqueResourceName(item.name, projectAgents, {
        projectName: project.name,
        excludedId: existingId ?? undefined,
      });
      const payload = {
        name: uniqueName,
        description: item.description,
        type: item.type,
        systemPrompt: item.systemPrompt ?? null,
        toolUseMode: item.toolUseMode,
        skillUseMode: item.skillUseMode,
        mcpUseMode: item.mcpUseMode,
        toolExecutionMode: item.toolExecutionMode,
        ...(item.injectSkillMarkdown !== undefined ? { injectSkillMarkdown: item.injectSkillMarkdown } : {}),
        ...(item.injectKnowledgeContext !== undefined ? { injectKnowledgeContext: item.injectKnowledgeContext } : {}),
        ...(item.contextStrategy !== undefined ? { contextStrategy: item.contextStrategy } : {}),
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: projectId as UUID,
        temperature: item.temperature ?? null,
        topP: item.topP ?? null,
        presencePenalty: item.presencePenalty ?? null,
        frequencyPenalty: item.frequencyPenalty ?? null,
        reasoningEffort: item.reasoningEffort ?? null,
        executionSequence: (item.executionSequence ?? []).map((entry) =>
          entry.type === 'model'
            ? {
                type: entry.type,
                id: this.requiredMapping(ids, snapshotExecutionBackendRef(entry), 'execution model') as UUID,
              }
            : {
                type: entry.type,
                id: this.requiredMapping(ids, snapshotExecutionBackendRef(entry), 'execution ACP') as UUID,
                registryId: entry.registryId ?? snapshot.harness.acpProviders?.find((item) => item.ref === snapshotExecutionBackendRef(entry))?.registryId,
              },
        ),
        model: item.modelRef
          ? ({
              id: this.requiredMapping(ids, item.modelRef, 'agent model'),
            } as never)
          : null,
        executionStrategy: item.executionStrategy ?? null,
        decisionModelId: resolveDecisionModelRef(item.decisionModelRef),
        decisionMode: item.decisionMode,
        decisionPolicy: item.decisionPolicy ?? null,
        cognitivePolicy: null,
        ...(item.runtimeProfile !== undefined ? { runtimeProfile: item.runtimeProfile } : {}),
        ...(item.runtimeBehaviorOverrides !== undefined ? { runtimeBehaviorOverrides: item.runtimeBehaviorOverrides } : {}),
      };
      const created = existingId ? await this.agents.updateAgent(existingId as UUID, payload) : await this.agents.createAgent(payload);
      if (knowledgeLabIds !== undefined) await this.knowledgeBindings!.replace(created, knowledgeLabIds as UUID[], 'portable-import');
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'agent',
        harnessRef: item.ref,
        localId: created.id,
        remoteRef: item.ref,
      });
    }
    if (this.guides) {
      const existingGuides = await this.guides.list(projectId);
      for (const item of snapshot.harness.guides) {
        const mappedGuideId = await this.refs.resolveMappedLocalId(projectId, item.ref);
        const existing = existingGuides.find((guide) => guide.id === mappedGuideId) ?? existingGuides.find((guide) => guide.name === item.name);
        let guide = existing;
        if (!existing) {
          if (item.sourceType === 'workspace-file' && item.sourcePath) {
            try {
              const localFileGuide = await this.guides.create({
                projectId,
                name: item.name,
                description: item.description,
                kind: item.kind,
                sourceType: 'workspace-file',
                sourcePath: item.sourcePath,
                managedContent: null,
                loading: item.loading,
                matchers: item.matchers,
                isPublic: item.isPublic,
                audience: item.audience ?? (item.isPublic ? 'all-project-agents' : 'selected-agents'),
                isActive: true,
              });
              if (localFileGuide.contentHash === item.contentHash) guide = localFileGuide;
              else await this.guides.remove(localFileGuide.id, projectId);
            } catch {
              guide = undefined;
            }
          }
          guide ??= await this.guides.create({
            projectId,
            name: item.name,
            description: item.description,
            kind: item.kind,
            sourceType: 'managed',
            sourcePath: null,
            managedContent: item.content,
            loading: item.loading,
            matchers: item.matchers,
            isPublic: item.isPublic,
            audience: item.audience ?? (item.isPublic ? 'all-project-agents' : 'selected-agents'),
            isActive: true,
          });
        } else if (!existing.isProtected) {
          if (item.sourceType === 'workspace-file' && item.sourcePath) {
            try {
              const localFileGuide = await this.guides.update({
                id: existing.id,
                projectId,
                name: item.name,
                description: item.description,
                kind: item.kind,
                sourceType: 'workspace-file',
                sourcePath: item.sourcePath,
                managedContent: null,
                loading: item.loading,
                matchers: item.matchers,
                isPublic: item.isPublic,
                audience: item.audience ?? (item.isPublic ? 'all-project-agents' : 'selected-agents'),
                isActive: true,
              });
              guide = localFileGuide.contentHash === item.contentHash ? localFileGuide : undefined;
            } catch {
              guide = undefined;
            }
          } else guide = undefined;
          guide ??= await this.guides.update({
            id: existing.id,
            projectId,
            name: item.name,
            description: item.description,
            kind: item.kind,
            sourceType: 'managed',
            sourcePath: null,
            managedContent: item.content,
            loading: item.loading,
            matchers: item.matchers,
            isPublic: item.isPublic,
            audience: item.audience ?? (item.isPublic ? 'all-project-agents' : 'selected-agents'),
            isActive: true,
          });
        }
        if (!guide) continue;
        await this.refs.registerMapping({
          projectId,
          entityType: 'guide',
          harnessRef: item.ref,
          localId: guide.id,
          remoteRef: item.ref,
        });
        for (const binding of item.bindings) {
          const agentId = this.requiredMapping(ids, binding.agentRef, 'guide agent');
          await this.guides.bind(projectId, guide.id, agentId, binding.alwaysLoadForAgent ?? binding.mode === 'required');
        }
      }
    }
    for (const item of snapshot.harness.commands) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const projectCommands = await this.commands.findAllCommands(projectId);
      const uniqueName = resolveUniqueResourceName(item.name, projectCommands, {
        projectName: project.name,
        excludedId: existingId ?? undefined,
      });
      const payload = {
        projectId: projectId as UUID,
        name: uniqueName,
        description: item.description,
        inputTemplate: item.inputTemplate ?? null,
      };
      const created = existingId ? await this.commands.updateCommand(projectId, existingId, payload) : await this.commands.createCommand(payload);
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'command',
        harnessRef: item.ref,
        localId: created.id,
        remoteRef: item.ref,
      });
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
        tools: item.tools.map((tool) => ({
          ...tool,
          mcpId: created.id as UUID,
          sourceName: item.name,
          group: item.name,
        })) as never,
      });
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'mcp',
        harnessRef: item.ref,
        localId: created.id,
        remoteRef: item.ref,
      });
    }
    for (const item of snapshot.harness.skills) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.skills.findOne({ where: { id: existingId } }) : null;
      const uniqueName = preparedSkillNames.get(item.ref) ?? item.name;
      const skill = this.skillMutations
        ? await this.skillMutations.applySnapshotRecord({
            skillRepository: this.skills,
            fileRepository: this.skillFiles,
            existing,
            projectId,
            name: uniqueName,
            description: item.description,
            files: item.files,
            clonedFrom: item.clonedFrom,
          })
        : await this.saveLegacySnapshotSkill(existing, projectId, uniqueName, item);
      ids.set(item.ref, skill.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'skill',
        harnessRef: item.ref,
        localId: skill.id,
        remoteRef: item.ref,
      });
    }
    for (const item of snapshot.harness.agents) {
      const agentId = ids.get(item.ref);
      if (!agentId) throw new NotFoundException(`Imported agent mapping is missing: ${item.ref}`);
      const toolCallPermissions = [
        ...(item.advisorBindings ?? []).map((binding) => ({
          kind: ToolCallPermissionKind.ADVISOR,
          advisorAgentId: this.requiredMapping(ids, binding.agentRef, 'Advisor agent'),
          advisorPolicy: binding.policy ?? null,
        })),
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
      await this.agents.updateAgent(agentId as UUID, {
        toolCallPermissions: toolCallPermissions as never,
      });
    }
    if (snapshot.harness.behaviors.length && !this.behaviorSettings) throw new BadRequestException('Behavior repository unavailable');
    for (const item of snapshot.harness.behaviors) {
      const current = await this.behaviorSettings!.findOne({
        where: { projectId, behaviorKey: item.key },
      });
      const modelId = item.modelRef ? ids.get(item.modelRef) : undefined;
      if (item.modelRef && !modelId) throw new BadRequestException('Behavior model reference unresolved');
      const prompts: Record<string, string> = this.remapRuntimeBehaviorPrompts(
        {
          ...item.prompts,
          ...(item.systemPrompt ? { systemPrompt: item.systemPrompt } : {}),
          ...(item.taskPrompt ? { taskPrompt: item.taskPrompt } : {}),
          ...(modelId ? { modelId } : {}),
        },
        snapshot,
        ids,
        item.key,
      );
      await this.behaviorSettings!.save(
        this.behaviorSettings!.create({
          ...current,
          projectId,
          behaviorKey: item.key,
          enabled: item.enabled,
          prompts,
          customized: true,
          defaultVersion: 'project-behavior/v1',
        }),
      );
      // Reconstruct the portable agency-backed structure onto the recipient's seeded behavior
      // agency (already created + marked by the system-agencies seed). Best-effort: a recipient
      // that has not seeded the agency yet simply keeps the imported settings row.
      if (this.systemBehaviors && (item.steps?.length || item.sharedPrompt || item.triggerCron !== undefined)) {
        try {
          if (item.sharedPrompt)
            await this.systemBehaviors.updateSharedPrompt({
              behaviorKey: item.key,
              projectId,
              prompt: item.sharedPrompt,
            });
          if (item.steps?.length) {
            await this.systemBehaviors.updateSteps({
              behaviorKey: item.key,
              projectId,
              steps: item.steps.map((step) => ({
                name: step.name,
                description: step.description,
                maxRetries: step.maxRetries,
              })),
            });
          }
          if (item.triggerCron !== undefined || item.triggerTimezone !== undefined) {
            await this.systemBehaviors.updateTrigger({
              behaviorKey: item.key,
              projectId,
              // Imported triggers stay inert unless the harness was explicitly reviewed.
              isActive: Boolean(options.reviewedHarness) && item.triggerActive,
              cronExpression: item.triggerCron ?? undefined,
              timezone: item.triggerTimezone ?? undefined,
            });
          }
        } catch (error) {
          this._logger.warn(
            {
              behaviorKey: item.key,
              error: error instanceof Error ? error.message : String(error),
            },
            'Could not reconstruct behavior structure on import; settings preserved',
          );
        }
      }
      if (item.hooks?.length && (item.key === 'memory-extraction' || item.key === 'self-improvement' || item.key === 'chronicle')) {
        await this.applyBehaviorHooks(projectId, item.key as BehaviorHookKey, item.hooks);
      }
    }
    if (snapshot.harness.sessionContextHooks?.length) {
      await this.applyBehaviorHooks(projectId, 'session-context', snapshot.harness.sessionContextHooks);
    }
    if (this.plugins) await this.plugins.applyPortableRequirements(projectId, snapshot.harness.plugins, ids);
    const agencyIds: string[] = [];
    for (const item of snapshot.harness.agencies) {
      const existingId = await this.resolveExistingAgency(projectId, item.ref);
      const projectAgencies = typeof this.agencies.findByProjectId === 'function' ? await this.agencies.findByProjectId(projectId as UUID) : [];
      const uniqueName = resolveUniqueResourceName(item.name, projectAgencies, {
        projectName: project.name,
        excludedId: existingId ?? undefined,
      });
      const payload = {
        name: uniqueName,
        description: item.description,
        outputFormat: item.outputFormat ? (item.outputFormat as OutputFormat) : undefined,
        projectId: projectId as UUID,
        originProjectId: projectId as UUID,
      };
      const agency = existingId ? await this.agencies.update(existingId as UUID, payload) : await this.agencies.create(payload);
      if (!existingId) newAgencyIds.add(agency.id);
      ids.set(item.ref, agency.id);
      agencyIds.push(agency.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'agency',
        harnessRef: item.ref,
        localId: agency.id,
        remoteRef: item.ref,
      });
    }
    for (const agency of snapshot.harness.agencies) {
      const agencyId = ids.get(agency.ref);
      if (!agencyId) throw new NotFoundException(`Imported agency mapping is missing: ${agency.ref}`);
      const processingPolicy = async (value: unknown) => {
        const mapped = await mapConversationProcessingReferences(value, async (kind, ref) =>
          kind === 'agent'
            ? this.requiredMapping(ids, ref, 'processing participant')
            : ((await this.resolveKnowledgeLabBindings(projectId, [ref], []))[0] ?? null),
        );
        return mapped ? ConversationProcessingPolicySchema.parse(mapped) : null;
      };
      const stepIds = new Map<string, string>();
      const terminals = await this.agencyFinalStepService.ensureTerminalSteps(agencyId as UUID);
      for (const step of agency.steps) {
        const terminalKind = this.agencyFinalStepService.classifyTerminalStep({
          name: step.name,
          stepKind: step.stepKind as never,
        });
        if (terminalKind) {
          const terminalId = terminalKind === 'final' ? terminals.finalStep.id : terminals.failStep.id;
          stepIds.set(step.ref, terminalId);
          await this.refs.registerMapping({
            projectId,
            entityType: 'step',
            harnessRef: step.ref,
            localId: terminalId,
            remoteRef: step.ref,
          });
          continue;
        }
        const existingStepId = await this.resolveExistingStep(projectId, step.ref, agencyId);
        const stepPayload = {
          agencyId,
          name: step.name,
          description: step.description ?? undefined,
          stepKind: step.stepKind as never,
          curationStage: step.curationStage,
          maxRetries: step.maxRetries,
          agentId: step.agentRef ? this.requiredMapping(ids, step.agentRef, 'step agent') : undefined,
        };
        const created = existingStepId ? await this.steps.update({ id: existingStepId, ...stepPayload }) : await this.steps.create(stepPayload);
        if (!created) throw new NotFoundException(`Imported step could not be reconciled: ${step.ref}`);
        stepIds.set(step.ref, created.id);
        await this.refs.registerMapping({
          projectId,
          entityType: 'step',
          harnessRef: step.ref,
          localId: created.id,
          remoteRef: step.ref,
        });
      }
      for (const step of agency.steps) {
        if (
          this.agencyFinalStepService.classifyTerminalStep({
            name: step.name,
            stepKind: step.stepKind as never,
          })
        )
          continue;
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
        ...(agency.conversationProcessing !== undefined ? { conversationProcessing: await processingPolicy(agency.conversationProcessing) } : {}),
        entryStepId: agency.entryStepRef ? (this.requiredMapping(stepIds, agency.entryStepRef, 'agency entry step') as UUID) : null,
      });
      if (agency.versions.length && this.agencyVersions) {
        const existingVersions = await this.agencyVersions.findVersionsByAgency(agencyId as UUID);
        for (const version of agency.versions) {
          const {
            id: _id,
            projectId: _project,
            entryStepId,
            parentAgencyId,
            entryStepRef,
            parentAgencyRef,
            steps: _steps,
            parentAgency: _parent,
            ...configuration
          } = version.snapshotJson;
          const portableEntry = entryStepRef ?? (typeof entryStepId === 'string' ? `step:${entryStepId}` : null);
          const portableParent = parentAgencyRef ?? (typeof parentAgencyId === 'string' ? `agency:${parentAgencyId}` : null);
          const snapshotJson = {
            ...configuration,
            ...(configuration.conversationProcessing !== undefined
              ? { conversationProcessing: await processingPolicy(configuration.conversationProcessing) }
              : {}),
            projectId,
            ...(entryStepRef !== undefined || entryStepId !== undefined
              ? {
                  entryStepId: portableEntry ? this.requiredMapping(stepIds, String(portableEntry), 'agency version entry step') : null,
                }
              : {}),
            ...(parentAgencyRef !== undefined || parentAgencyId !== undefined
              ? {
                  parentAgencyId: portableParent ? this.requiredMapping(ids, String(portableParent), 'agency version parent') : null,
                }
              : {}),
          };
          const existingVersion = existingVersions.find((candidate) => candidate.version === version.version);
          if (existingVersion) {
            await this.agencyVersions.updateVersion(existingVersion.id, {
              snapshotJson: snapshotJson as never,
              isCurrent: version.isCurrent,
            });
          } else {
            await this.agencyVersions.saveVersion({
              agencyId,
              ...version,
              snapshotJson: snapshotJson as never,
            });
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
    for (const conversation of snapshot.conversations.items) await this.importConversation(projectId, conversation, ids);
    for (const item of snapshot.tasks.items) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.tasks.findOne({ where: { id: existingId, projectId } }) : null;
      if (existing?.triggerExecution?.curation) throw new BadRequestException('Private curation tasks cannot be overwritten by project snapshots');
      const created = await this.tasks.save(
        this.tasks.create({
          ...(existing ?? {}),
          projectId,
          type: item.type as never,
          status: item.status as never,
          input: item.input ?? '',
          output: item.output ?? null,
          agencyId: item.agencyRef ? this.requiredMapping(ids, item.agencyRef, 'task agency') : null,
          // Preserve the originating author id for display. Never overwrite a local owner scope.
          userProfileId: existing?.userProfileId ?? item.authorId ?? null,
        }),
      );
      ids.set(item.ref, created.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'task',
        harnessRef: item.ref,
        localId: created.id,
        remoteRef: item.ref,
      });
    }
    for (const item of snapshot.tasks.traces) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.traces.findOne({ where: { id: existingId, projectId } }) : null;
      if (existing?.taskId) {
        const owner = await this.tasks.findOne({
          where: { id: existing.taskId },
        });
        if (owner?.triggerExecution?.curation) throw new BadRequestException('Private curation traces cannot be overwritten by project snapshots');
      }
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
      await this.refs.registerMapping({
        projectId,
        entityType: 'trace',
        harnessRef: item.ref,
        localId: created.id,
        remoteRef: item.ref,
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
      await this.refs.registerMapping({
        projectId,
        entityType: 'task-comment',
        harnessRef: item.ref,
        localId: saved.id,
        remoteRef: item.ref,
      });
    }
    // Recordings are metadata only: a recipient never receives a source path or media file.
    for (const item of snapshot.recordings) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId
        ? await this.recordings.findOne({
            where: { id: existingId, projectId },
          })
        : null;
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
      await this.refs.registerMapping({
        projectId,
        entityType: 'recording',
        harnessRef: item.ref,
        localId: saved.id,
        remoteRef: item.ref,
      });
    }
    // Desired activation is preserved, but unsafe absolute paths never activate.
    for (const item of snapshot.triggers) {
      const existingId = await this.resolveExistingTrigger(projectId, item.ref);
      // Older snapshots duplicated behavior schedules as targetless generic
      // triggers. Never erase their local behavior-owned agency binding.
      const existing = existingId ? await this.triggers.findOneByOrFail({ id: existingId, projectId }) : null;
      const behaviorTarget =
        existing &&
        (existing.behaviorKey ||
          (existing.agencyId && (await this.agencies.findAgenciesByIds([existing.agencyId as UUID])).some((agency) => agency.behaviorKey)) ||
          (existing.agentId && (await this.agents.findAgentsByIds([existing.agentId as UUID])).some((agent) => agent.behaviorKey)));
      if (behaviorTarget) {
        ids.set(item.ref, existing.id);
        continue;
      }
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
      const saved = existing ? await this.triggers.save(Object.assign(existing, payload)) : await this.triggers.save(this.triggers.create(payload));
      ids.set(item.ref, saved.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'trigger',
        harnessRef: item.ref,
        localId: saved.id,
        remoteRef: item.ref,
      });
    }
    // Crossing machines never carries permission to apply a proposal automatically.
    for (const item of snapshot.improvements) {
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId
        ? await this.improvements.findOne({
            where: { id: existingId, projectId },
          })
        : null;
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
          metadata: {
            sharedImport: {
              sourceRef: item.ref,
              originalStatus: item.status,
              requiresReview: true,
            },
          },
        }),
      );
      await this.refs.registerMapping({
        projectId,
        entityType: 'improvement',
        harnessRef: item.ref,
        localId: saved.id,
        remoteRef: item.ref,
      });
    }
    if (this.workspaceSnapshots) {
      const workspaceMappings = await this.workspaceSnapshots.reconcile(projectId, snapshot.workspaces, options.reviewedHarness === true);
      const mappingTypes = new Map<string, HarnessRefType>([
        ...snapshot.workspaces.bundles.map((item) => [item.ref, 'workspace-bundle'] as const),
        ...snapshot.workspaces.lineages.map((item) => [item.ref, 'workspace-lineage'] as const),
        ...snapshot.workspaces.revisionSets.map((item) => [item.ref, 'revision-set'] as const),
        ...snapshot.workspaces.promotions.map((item) => [item.ref, 'promotion'] as const),
      ]);
      for (const [ref, localId] of workspaceMappings) {
        const entityType = mappingTypes.get(ref);
        if (!entityType) throw new NotFoundException(`Snapshot workspace mapping ref is missing: ${ref}`);
        await this.refs.registerMapping({
          projectId,
          entityType,
          harnessRef: ref,
          localId,
          remoteRef: ref,
        });
      }
    }
    for (const deleted of options.portableDeletions ?? []) {
      const localId = await this.refs.resolveMappedLocalId(projectId, deleted.ref);
      if (!localId) continue;
      if (deleted.kind === 'agent') {
        const owned = await this.agents.findAgentById(localId as UUID).catch(() => null);
        if (owned?.scopeProjectId !== projectId) continue;
        if (!this.deleteAgent) throw new Error('Portable agent deletion service is unavailable');
        await this.deleteAgent.execute(localId as UUID);
      } else if (deleted.kind === 'agency') {
        const owned = await this.agencies.findById(localId as UUID).catch(() => null);
        if (owned?.projectId !== projectId) continue;
        if (!this.deleteAgency) throw new Error('Portable agency deletion service is unavailable');
        await this.deleteAgency.execute(localId as UUID);
      } else if (deleted.kind === 'skill') {
        const owned = await this.skills.findOne({
          where: { id: localId, originProjectId: projectId },
        });
        if (owned) await this.skillMutations?.remove(localId);
      } else if (deleted.kind === 'guide') {
        const owned = (await this.guides?.list(projectId))?.find((guide) => guide.id === localId);
        if (owned) await this.guides?.remove(localId, projectId);
      }
    }
    await this.projects.update(projectId, {
      name: resolveUniqueResourceName(snapshot.meta.name, await this.projects.findAll(), { excludedId: projectId }),
      emoji: snapshot.meta.emoji ?? null,
      description: snapshot.meta.description ?? null,
      useRtk: snapshot.meta.useRtk,
      injectMemoryContext: snapshot.meta.injectMemoryContext ?? true,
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

  private async prepareSkillImports(projectId: string, project: ProjectEntity, snapshot: ProjectSnapshot) {
    const accepted = await this.skills.find({
      where: { originProjectId: projectId },
    });
    const names = new Map<string, string>();
    const changes: Array<{
      previousName?: string;
      nextName: string;
      files: Array<{ path: string; content: string }>;
    }> = [];
    for (const item of snapshot.harness.skills) {
      this.skillMutations?.validatePortablePackage(item.files);
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const existing = existingId ? await this.skills.findOne({ where: { id: existingId } }) : null;
      const name = resolveUniqueResourceName(item.name, accepted, {
        projectName: project.name,
        excludedId: existing?.id,
      });
      names.set(item.ref, name);
      if (existing) {
        const index = accepted.findIndex((candidate) => candidate.id === existing.id);
        if (index >= 0) accepted[index] = { ...existing, name };
      } else
        accepted.push(
          this.skills.create({
            id: `snapshot:${item.ref}`,
            name,
            description: item.description,
            originProjectId: projectId,
          }),
        );
      changes.push({
        previousName: existing ? skillStorageKey(existing) : undefined,
        nextName: skillStorageKey({ name, originProjectId: projectId }),
        files: item.files,
      });
    }
    return { names, changes };
  }

  private async saveLegacySnapshotSkill(
    existing: SkillEntity | null,
    projectId: string,
    name: string,
    item: ProjectSnapshot['harness']['skills'][number],
  ): Promise<SkillEntity> {
    const skill = await this.skills.save(
      this.skills.create({
        ...(existing ?? {}),
        name,
        description: item.description,
        originProjectId: projectId,
        installationOrigin: 'local',
      }),
    );
    if (existing) await this.skillFiles.delete({ skill: { id: skill.id } });
    await this.skillFiles.save(item.files.map((file) => this.skillFiles.create({ skill, ...file })));
    return skill;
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
    await this.refs.registerMapping({
      projectId,
      entityType: 'conversation',
      harnessRef: source.ref,
      localId: conversation.id,
      remoteRef: source.ref,
    });
    const persisted = await this.messages.find({
      where: { conversationId: conversation.id as UUID },
    });
    const byId = new Map(persisted.map((message) => [message.id as string, message]));
    const claimed = new Set<string>();
    for (const message of source.messages) {
      const mappedId = await this.refs.resolveMappedLocalId(projectId, message.ref);
      let existing = mappedId ? byId.get(mappedId) : undefined;
      if (mappedId && !existing && (await this.messages.findOneBy({ id: mappedId as UUID }))) {
        throw new BadRequestException(`Snapshot message belongs to another conversation: ${message.ref}`);
      }
      if (!mappedId) {
        // Older imports did not persist message mappings. Adopt only an
        // unambiguous matching legacy row; never overwrite a mapped local reply.
        const candidates: MessageEntity[] = [];
        for (const candidate of persisted) {
          if (claimed.has(candidate.id) || candidate.role !== message.role || candidate.createdAt.getTime() !== new Date(message.createdAt).getTime()) continue;
          if (!(await this.refs.findMappedHarnessRef(projectId, 'message', candidate.id))) candidates.push(candidate);
        }
        const exact = candidates.filter((candidate) => JSON.stringify(candidate.content) === JSON.stringify(message.content));
        existing = candidates.length === 1 ? candidates[0] : exact.length === 1 ? exact[0] : undefined;
      }
      const saved = await this.messages.save(
        this.messages.create({
          ...(existing ?? {}),
          ...(mappedId ? { id: mappedId as UUID } : {}),
          conversationId: conversation.id as UUID,
          role: message.role,
          content: message.content as string | MessageContentPart[],
          input: message.input ?? null,
          output: message.output ?? null,
          streamParts: message.streamParts ?? existing?.streamParts ?? null,
          // Authorship is embedded and immutable; keep the frozen author from the snapshot.
          actorUserId: (message.authorId ?? existing?.actorUserId ?? null) as UUID | null,
          authorName: message.authorName ?? existing?.authorName ?? null,
          createdAt: new Date(message.createdAt),
        }),
      );
      claimed.add(saved.id);
      await this.refs.registerMapping({
        projectId,
        entityType: 'message',
        harnessRef: message.ref,
        localId: saved.id,
        remoteRef: message.ref,
      });
    }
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

  async describeAcpBindings(projectId: string, requirements: Array<{ ref: string; name: string; registryId?: string }>) {
    const profile = await this.registryBindings?.captureResolver();
    return Promise.all(
      requirements.map(async (requirement) => {
        const id = await this.refs.resolveMappedLocalId(projectId, requirement.ref);
        const local = profile ? await profile.resolve(requirement.registryId, id) : id ? await this.acpProviders?.findOneBy({ id: id as UUID }) : null;
        return { ...requirement, localId: local?.id ?? null };
      }),
    );
  }

  async describeDecisionBindings(projectId: string, requirements: NonNullable<ProjectSnapshot['harness']['decisionModels']>) {
    const local = (await this.decisionModels?.find()) ?? [];
    return Promise.all(
      requirements.map(async (requirement) => {
        const id = (await this.refs.resolveMappedLocalId(projectId, requirement.ref)) ?? parseHarnessRef(requirement.ref).id;
        return {
          ...requirement,
          localId: local.find((model) => model.id === id)?.id ?? null,
        };
      }),
    );
  }

  private async resolveCognitiveDecisionBindings(projectId: string, snapshot: ProjectSnapshot, selected: Record<string, string>) {
    const requirements = snapshot.harness.decisionModels ?? [];
    const refs = new Set(requirements.map((requirement) => requirement.ref));
    for (const ref of Object.keys(selected))
      if (!refs.has(ref)) throw new BadRequestException(`Decision engine binding is not referenced by this import: ${ref}`);
    if (refs.size === 0) return new Map<string, string>();
    const local = (await this.decisionModels?.find()) ?? [];
    const bindings = new Map<string, string>();
    for (const requirement of requirements) {
      const id = selected[requirement.ref] ?? (await this.refs.resolveMappedLocalId(projectId, requirement.ref)) ?? parseHarnessRef(requirement.ref).id;
      const model = local.find((candidate) => candidate.id === id);
      if (!model) throw new BadRequestException(`Cognitive decision engine requires a local binding: ${requirement.ref}`);
      if ([...bindings.values()].includes(model.id))
        throw new BadRequestException(`Distinct cognitive decision engines cannot share a local binding: ${requirement.ref}`);
      bindings.set(requirement.ref, model.id);
    }
    return bindings;
  }

  private async resolveAcpBindings(projectId: string, snapshot: ProjectSnapshot, selected: Record<string, string>) {
    const refs = new Set([
      ...(snapshot.harness.acpProviders ?? []).map((item) => item.ref),
      ...snapshot.harness.agents.flatMap((agent) =>
        portableCognitiveEngines(agent.cognitivePolicy)
          .filter((engine) => engine.kind === 'acp')
          .map((engine) => engine.ref),
      ),
      ...snapshot.harness.behaviors.flatMap((behavior) => this.runtimeBehaviorEngineHarnessRefs(behavior).filter((ref) => ref.startsWith('acp-provider:'))),
      ...snapshot.harness.agents.flatMap((agent) => (agent.executionSequence ?? []).filter((entry) => entry.type === 'acp').map(snapshotExecutionBackendRef)),
    ]);
    for (const ref of Object.keys(selected)) if (!refs.has(ref)) throw new BadRequestException(`ACP local binding is not referenced by this import: ${ref}`);
    const profile = await this.registryBindings?.captureResolver();
    const bindings = new Map<string, string>();
    for (const ref of refs) {
      const id = selected[ref] ?? (await this.refs.resolveMappedLocalId(projectId, ref));
      const requirement = snapshot.harness.acpProviders?.find((item) => item.ref === ref);
      const sourceRegistry =
        snapshot.harness.agents
          .flatMap((agent) => agent.executionSequence ?? [])
          .find((entry) => entry.type === 'acp' && snapshotExecutionBackendRef(entry) === ref)?.registryId ?? requirement?.registryId;
      const local = profile ? await profile.resolve(sourceRegistry, id) : id ? await this.acpProviders?.findOneBy({ id: id as UUID }) : null;
      if (!local)
        throw new BadRequestException(
          `Configure no Perfil o mapeamento ACP para: ${snapshot.harness.acpProviders?.find((item) => item.ref === ref)?.name ?? ref}`,
        );
      bindings.set(ref, local.id);
    }
    return bindings;
  }

  private isLocallySafeTrigger(item: ProjectSnapshot['triggers'][number]): boolean {
    const path = item.folderPath ?? item.filePattern;
    if (path && (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.split(/[\\/]/).includes('..'))) return false;
    if (item.cronExpression && !item.timezone) return false;
    return true;
  }

  private assertAllReferences(snapshot: ProjectSnapshot): void {
    const reservedRefs = new Set(
      [
        ...snapshot.harness.providers,
        ...snapshot.harness.models,
        ...(snapshot.harness.acpProviders ?? []),
        ...(snapshot.harness.decisionModels ?? []),
        ...snapshot.harness.agents,
        ...snapshot.harness.agencies,
        ...snapshot.harness.commands,
        ...snapshot.harness.mcps,
        ...snapshot.harness.skills,
        ...snapshot.harness.plugins,
        ...snapshot.harness.agencies.flatMap((agency) => agency.steps),
        ...snapshot.conversations.items,
        ...snapshot.tasks.items,
        ...snapshot.tasks.comments,
        ...snapshot.tasks.traces,
        ...snapshot.recordings,
        ...snapshot.triggers,
        ...snapshot.improvements,
        ...snapshot.workspaces.bundles,
        ...snapshot.workspaces.lineages,
        ...snapshot.workspaces.revisionSets,
        ...snapshot.workspaces.promotions,
      ].map((item) => item.ref),
    );
    for (const item of [...snapshot.harness.tools, ...snapshot.harness.toolPacks]) {
      reservedRefs.add(item.delivery === 'embedded' ? item.artifact.ref : item.ref);
    }
    for (const conversation of snapshot.conversations.items)
      for (const message of conversation.messages) {
        if (reservedRefs.has(message.ref)) throw new BadRequestException(`Snapshot message ref is duplicated or aliases another resource: ${message.ref}`);
        reservedRefs.add(message.ref);
      }
    const agencies = new Set(snapshot.harness.agencies.map((item) => item.ref));
    const agents = new Set(snapshot.harness.agents.map((item) => item.ref));
    const behaviorModels = new Set(snapshot.harness.models.map((item) => item.ref));
    for (const behavior of snapshot.harness.behaviors) {
      if (behavior.agentRef && !agents.has(behavior.agentRef)) throw new BadRequestException('Behavior references a missing agent');
      if (behavior.modelRef && !behaviorModels.has(behavior.modelRef)) throw new BadRequestException('Behavior references a missing model');
      // Non-controller ACP behaviors carry `prompts.agentId` as a portable agent reference; it must
      // resolve to an agent included in the snapshot. 'agent-controller' instead carries a provider
      // id validated below via the cognitive engine refs.
      if (behavior.key !== 'agent-controller' && behavior.prompts.executorKind === 'acp' && behavior.prompts.agentId?.trim()) {
        if (!agents.has(behavior.prompts.agentId.trim()))
          throw new NotFoundException(`Snapshot behavior ACP agent ref is missing: ${behavior.prompts.agentId.trim()}`);
      }
      if ('__agentId' in behavior.prompts || 'prompt' in behavior.prompts)
        throw new BadRequestException('Behavior snapshot contains local or duplicate agent prompt data');
    }
    const mcps = new Set(snapshot.harness.mcps.map((item) => item.ref));
    const skills = new Set(snapshot.harness.skills.map((item) => item.ref));
    const conversations = new Set(snapshot.conversations.items.map((item) => item.ref));
    const providers = new Set(snapshot.harness.providers.map((item) => item.ref));
    const models = new Set([...snapshot.harness.models, ...(snapshot.harness.modelRequirements ?? [])].map((item) => item.ref));
    const acpProviders = snapshot.harness.acpProviders ? new Set(snapshot.harness.acpProviders.map((item) => item.ref)) : null;
    const decisions = new Set((snapshot.harness.decisionModels ?? []).map((item) => item.ref));
    for (const behavior of snapshot.harness.behaviors) {
      for (const ref of this.runtimeBehaviorEngineHarnessRefs(behavior)) {
        const kind = ref.startsWith('model:') ? 'model' : ref.startsWith('acp-provider:') ? 'acp' : ref.startsWith('decision-model:') ? 'decision' : null;
        const available = kind === 'model' ? models : kind === 'acp' ? acpProviders : kind === 'decision' ? decisions : null;
        if (available && !available.has(ref)) throw new NotFoundException(`Snapshot cognitive ${kind} engine ref is missing: ${ref}`);
      }
    }
    const tasks = new Set(snapshot.tasks.items.map((item) => item.ref));
    const tools = new Set(snapshot.harness.tools.map((item) => (item.delivery === 'embedded' ? item.artifact.ref : item.ref)));
    for (const tool of snapshot.harness.builtinToolRequirements ?? []) tools.add(tool.ref);
    const allSteps = new Set(snapshot.harness.agencies.flatMap((agency) => agency.steps.map((step) => step.ref)));
    this.assertAcyclicSubAgencies(snapshot);
    for (const ref of snapshot.meta.linkedAgentRefs) {
      if (!agents.has(ref)) throw new NotFoundException(`Snapshot linked agent ref is missing: ${ref}`);
    }
    for (const ref of snapshot.meta.linkedAgencyRefs) {
      if (!agencies.has(ref)) throw new NotFoundException(`Snapshot linked agency ref is missing: ${ref}`);
    }
    for (const agent of snapshot.harness.agents) {
      for (const binding of agent.advisorBindings ?? []) {
        if (!agents.has(binding.agentRef) || binding.agentRef === agent.ref)
          throw new BadRequestException(`Snapshot advisor reference is missing or self-referencing: ${binding.agentRef}`);
      }
      for (const engine of portableCognitiveEngines(agent.cognitivePolicy)) {
        const available = engine.kind === 'model' ? models : engine.kind === 'acp' ? acpProviders : decisions;
        if (!available?.has(engine.ref)) throw new NotFoundException(`Snapshot cognitive ${engine.kind} engine ref is missing: ${engine.ref}`);
      }
      if (agent.modelRef && !models.has(agent.modelRef)) throw new NotFoundException(`Snapshot agent model ref is missing: ${agent.modelRef}`);
      for (const entry of agent.executionSequence ?? []) {
        if (entry.type === 'acp' && acpProviders && !acpProviders.has(snapshotExecutionBackendRef(entry))) {
          throw new NotFoundException(`Snapshot execution ACP ref is missing: ${snapshotExecutionBackendRef(entry)}`);
        }
        if (entry.type === 'model' && !models.has(snapshotExecutionBackendRef(entry))) {
          throw new NotFoundException(`Snapshot execution model ref is missing: ${snapshotExecutionBackendRef(entry)}`);
        }
      }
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
      for (const version of agency.versions) {
        const config = version.snapshotJson;
        const entry = config.entryStepRef ?? (typeof config.entryStepId === 'string' ? `step:${config.entryStepId}` : null);
        const parent = config.parentAgencyRef ?? (typeof config.parentAgencyId === 'string' ? `agency:${config.parentAgencyId}` : null);
        if (entry != null && (typeof entry !== 'string' || !steps.has(entry)))
          throw new NotFoundException('Snapshot agency version entry ref is missing or outside its agency');
        if (parent != null && (typeof parent !== 'string' || !agencies.has(parent)))
          throw new NotFoundException('Snapshot agency version parent ref is missing');
      }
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
        // Sharing preserves the same editable drafts accepted by the step API.
        // AgencyGraphTopologyService requires exactly one route before execution.
        if (!step.parentRef && (step.subAgencyRef || parallelParents.has(step.ref)) && step.allowedNextStepRefs.length > 1) {
          throw new NotFoundException(`Snapshot aggregator step cannot have multiple routes: ${step.ref}`);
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
    const bundles = new Set(snapshot.workspaces.bundles.map((item) => item.ref));
    const lineages = new Set(snapshot.workspaces.lineages.map((item) => item.ref));
    const revisionSets = new Set(snapshot.workspaces.revisionSets.map((item) => item.ref));
    for (const lineage of snapshot.workspaces.lineages) {
      if (!bundles.has(lineage.bundleRef)) throw new NotFoundException(`Snapshot workspace bundle ref is missing: ${lineage.bundleRef}`);
    }
    for (const revisionSet of snapshot.workspaces.revisionSets) {
      if (!bundles.has(revisionSet.bundleRef)) throw new NotFoundException(`Snapshot revision set bundle ref is missing: ${revisionSet.bundleRef}`);
    }
    for (const promotion of snapshot.workspaces.promotions) {
      if (!lineages.has(promotion.lineageRef)) throw new NotFoundException(`Snapshot promotion lineage ref is missing: ${promotion.lineageRef}`);
      if (!revisionSets.has(promotion.revisionSetRef))
        throw new NotFoundException(`Snapshot promotion revision set ref is missing: ${promotion.revisionSetRef}`);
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

  private async applyBehaviorHooks(
    projectId: string,
    behaviorKey: BehaviorHookKey,
    hooks: NonNullable<ProjectSnapshot['harness']['behaviors'][number]['hooks']>,
  ): Promise<void> {
    if (!this.behaviorHookBindings) return;
    if (this.behaviorHooks) await this.behaviorHooks.ensureNativeHooks(projectId);
    for (const hook of hooks) {
      const existing = hook.nativeKey
        ? await this.behaviorHookBindings.findOne({
            where: { projectId, behaviorKey, nativeKey: hook.nativeKey },
          })
        : await this.behaviorHookBindings.findOne({
            where: {
              projectId,
              behaviorKey,
              event: hook.event,
              name: hook.name,
              kind: 'custom',
            },
          });
      if (existing) {
        existing.enabled = hook.enabled;
        existing.matcher = hook.matcher ?? null;
        existing.handlers = hook.handlers;
        existing.description = hook.description;
        existing.cronExpression = hook.cronExpression ?? null;
        existing.timezone = hook.timezone ?? null;
        existing.sortOrder = hook.sortOrder;
        await this.behaviorHookBindings.save(existing);
        continue;
      }
      if (hook.kind === 'native') continue;
      await this.behaviorHookBindings.save(
        this.behaviorHookBindings.create({
          projectId,
          behaviorKey,
          event: hook.event,
          kind: 'custom',
          nativeKey: null,
          name: hook.name,
          description: hook.description,
          enabled: hook.enabled,
          matcher: hook.matcher ?? null,
          handlers: hook.handlers,
          cronExpression: hook.cronExpression ?? null,
          timezone: hook.timezone ?? null,
          sortOrder: hook.sortOrder,
        }),
      );
    }
  }

  private parseRuntimeBehaviorEngineToken(token: string) {
    const [kind, id] = token.split(':');
    if ((kind === 'model' || kind === 'decision' || kind === 'acp') && id?.trim()) return { kind, id: id.trim() } as const;
    return null;
  }

  private runtimeBehaviorEngineHarnessRefs(behavior: ProjectSnapshot['harness']['behaviors'][number]): string[] {
    return [...this.directRuntimeBehaviorEngineHarnessRefs(behavior), ...this.listRuntimeBehaviorEngineHarnessRefs(behavior.prompts)];
  }

  private directRuntimeBehaviorEngineHarnessRefs(behavior: ProjectSnapshot['harness']['behaviors'][number]): string[] {
    const refs: string[] = [];
    const prompts = behavior.prompts;
    if (prompts.modelId?.trim()) refs.push(`model:${prompts.modelId.trim()}`);
    if (prompts.decisionModelId?.trim()) refs.push(`decision-model:${prompts.decisionModelId.trim()}`);
    // Only 'agent-controller' resolves `agentId` as a cognitive ACP *provider* engine. Every other
    // behavior carries `agentId` as a portable *agent* reference (validated separately), so it must
    // not be surfaced here as an ACP provider requirement/binding.
    if (behavior.key === 'agent-controller' && prompts.executorKind === 'acp' && prompts.agentId?.trim()) refs.push(`acp-provider:${prompts.agentId.trim()}`);
    return refs;
  }

  private listRuntimeBehaviorEngineHarnessRefs(prompts: ProjectSnapshot['harness']['behaviors'][number]['prompts']): string[] {
    const refs: string[] = [];
    for (const raw of `${prompts.engineRefs ?? ''},${prompts.deniedRefs ?? ''}`.split(',')) {
      const parsed = this.parseRuntimeBehaviorEngineToken(raw.trim());
      if (parsed) refs.push(`${COGNITIVE_REF_TYPES[parsed.kind]}:${parsed.id}`);
    }
    return refs;
  }

  private remapRuntimeBehaviorPrompts(
    prompts: Record<string, string>,
    snapshot: ProjectSnapshot,
    ids: Map<string, string>,
    behaviorKey?: ProjectSnapshot['harness']['behaviors'][number]['key'],
  ): Record<string, string> {
    const next = { ...prompts };
    const decisionSourceIdToRef = new Map((snapshot.harness.decisionModels ?? []).map((requirement) => [parseHarnessRef(requirement.ref).id, requirement.ref]));
    if (next.decisionModelId?.trim()) {
      const raw = next.decisionModelId.trim();
      const ref = decisionSourceIdToRef.get(raw) ?? `decision-model:${raw}`;
      const mapped = ids.get(ref);
      if (mapped) next.decisionModelId = mapped;
    }
    if (next.modelId?.trim()) {
      const mapped = ids.get(`model:${next.modelId.trim()}`);
      if (mapped) next.modelId = mapped;
    }
    if (next.agentId?.trim()) {
      const raw = next.agentId.trim();
      if (behaviorKey === 'agent-controller') {
        // agentId is a cognitive ACP provider id, bound to the local provider by acp-provider ref.
        const mapped = ids.get(`acp-provider:${raw}`);
        if (mapped) next.agentId = mapped;
      } else {
        // agentId is a portable agent reference (`agent:<uuid>`); rebind to the local agent id.
        const mapped = ids.get(raw);
        if (mapped) next.agentId = mapped;
      }
    }
    for (const key of ['engineRefs', 'deniedRefs'] as const) {
      if (!next[key]?.trim()) continue;
      next[key] = next[key]
        .split(',')
        .map((part) => {
          const token = part.trim();
          if (!token) return '';
          const parsed = this.parseRuntimeBehaviorEngineToken(token);
          if (!parsed) return token;
          const harnessRef = `${COGNITIVE_REF_TYPES[parsed.kind]}:${parsed.id}`;
          const mapped = ids.get(harnessRef);
          return mapped ? `${parsed.kind}:${mapped}` : token;
        })
        .filter(Boolean)
        .join(',');
    }
    return next;
  }

  private warnLegacyNativeMemories(snapshot: ProjectSnapshot): void {
    const memories = snapshot.memories;
    const hasLegacy = Boolean(memories.profile) || (memories.entries?.length ?? 0) > 0 || Boolean(memories.scopeSetting);
    if (!hasLegacy) return;
    this._logger.warn(
      {
        profile: Boolean(memories.profile),
        entries: memories.entries?.length ?? 0,
        scopeSetting: Boolean(memories.scopeSetting),
      },
      'Legacy native memory data in snapshot will not be imported; project memory now lives in local ai-memory stores',
    );
  }
}

function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}
