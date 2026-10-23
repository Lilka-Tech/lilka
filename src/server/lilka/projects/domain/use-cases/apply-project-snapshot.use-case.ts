import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { CreateVersionUseCase } from '@/server/lilka/agency-versions/domain/use-cases/create-version.use-case';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { normalizeAgentCapabilityModes } from '@/server/lilka/agents/domain/services/agent-capability-mode.policy';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/domain/entities/hook-migration-diagnostic.entity';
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
import { buildHarnessRef, type HarnessRefType } from '@/server/shared/helpers/harness-ref.helper';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import { portableProviderBaseUrl } from '@/server/shared/helpers/project-snapshot-security.helper';
import { mapConversationProcessingReferences } from '@/server/shared/portable/conversation-processing.schema';
import type { ToolArtifactV1 } from '@/server/shared/schemas/custom-tool.schema';
import {
  type ProjectSnapshot,
  ProjectSnapshotSchema,
  reconcilePortableProjectHooks,
  snapshotExecutionBackendRef,
} from '@/server/shared/schemas/project-snapshot.schema';
import { ConversationProcessingPolicySchema } from '@/server/shared/types/conversation-processing';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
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
    @Optional() @InjectRepository(HookDefinitionEntity) private readonly projectHooks?: Repository<HookDefinitionEntity>,
    @Optional() @InjectRepository(HookActionEntity) private readonly projectHookActions?: Repository<HookActionEntity>,
    @Optional() @InjectRepository(HookMigrationDiagnosticEntity) private readonly hookDiagnostics?: Repository<HookMigrationDiagnosticEntity>,
    @Optional() private readonly skillMutations?: SkillMutationService,
    @Optional() private readonly deleteAgent?: DeleteAgentUseCase,
    @Optional() private readonly deleteAgency?: DeleteAgencyUseCase,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
    @Optional() @Inject(AgentKnowledgeLabBindingService) private readonly knowledgeBindings?: AgentKnowledgeLabBindingService,
  ) {}

  async execute(projectId: string, input: ProjectSnapshot, options: ProjectSnapshotApplyOptions = {}): Promise<ProjectEntity> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    const legacyInput = input as unknown as { schemaVersion?: number; harness?: { behaviors?: Array<{ key?: string }> } };
    const legacyBehaviorKeys =
      (legacyInput.schemaVersion ?? 0) < 13 && Array.isArray(legacyInput.harness?.behaviors)
        ? legacyInput.harness.behaviors.map((item, index) => item.key ?? `item-${index}`)
        : [];
    const snapshot = ProjectSnapshotSchema.parse(input);
    this.warnLegacyNativeMemories(snapshot);
    this.assertAllReferences(snapshot);
    const preparedSkills = await this.prepareSkillImports(projectId, project, snapshot);
    if (!this.unitOfWork) {
      // Kept only for isolated legacy unit tests that construct the use case by
      // hand. Nest always provides the real TypeORM unit of work.
      return this.applyValidatedSnapshot(projectId, snapshot, project, options, preparedSkills.names, legacyBehaviorKeys);
    }
    const apply = () =>
      this.unitOfWork!.run(this, (transactional) =>
        transactional.applyValidatedSnapshot(projectId, snapshot, project, options, preparedSkills.names, legacyBehaviorKeys),
      );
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
    legacyBehaviorKeys: string[],
  ): Promise<ProjectEntity> {
    const acpBindings = await this.resolveAcpBindings(projectId, snapshot, options.acpBindings ?? {});
    await this.projects.update(projectId, {
      lastSyncStatus: ProjectSyncStatus.SYNCING,
      lastSyncError: null,
    });
    const ids = new Map<string, string>();
    const credentialIds = new Map<string, string>();
    for (const [ref, id] of acpBindings) ids.set(ref, id);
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
    for (const sourceProvider of snapshot.harness.providers) {
      const item = sourceProvider.name === 'lilka-free' ? { ...sourceProvider, name: 'custom-models' } : sourceProvider;
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const mapped = existingId ? await providersRepository?.findById(existingId) : null;
      // An origin mapping does not authorize sending an existing secret to a new endpoint.
      const existing = mapped?.name === item.name && sameProviderEndpoint(mapped.baseUrl, item.baseUrl) ? mapped : null;
      const credentials = (existing?.credentials ?? []).map((credential) => ({ ...credential }));
      for (const credential of item.credentials ?? []) {
        const ref = buildHarnessRef('provider-credential', `${item.ref}:${credential.id}`);
        const mappedId = await this.refs.resolveMappedLocalId(projectId, ref);
        const local = mappedId ? credentials.find((entry) => entry.id === mappedId) : undefined;
        // A portable key is metadata, never authorization to adopt an unrelated local secret.
        const localId = local?.id ?? randomUUID();
        const occupied = new Set(credentials.filter((entry) => entry.id !== localId).map((entry) => entry.name.toLowerCase()));
        let name = credential.name;
        let suffix = 2;
        while (occupied.has(name.toLowerCase())) {
          const addition = ` (${suffix++})`;
          name = `${credential.name.slice(0, 100 - addition.length)}${addition}`;
        }
        if (!local) credentials.push({ id: localId, name, apiKey: '' });
        else local.name = name;
        credentialIds.set(ref, localId);
      }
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
          baseUrl: existing.baseUrl,
          billingMode: item.billingMode,
          authFields,
          credentials,
          configurationRequired: !existing.apiKey && !credentials.some((credential) => credential.apiKey) && !authFields.some((field) => field.value),
        });
        ids.set(item.ref, existing.id);
      } else {
        if (!providersRepository) throw new NotFoundException('Provider repository is unavailable for Harness v4 import');
        const created = await providersRepository.create({
          name: item.name,
          baseUrl: item.baseUrl,
          apiKey: '',
          authFields,
          credentials,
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
      for (const credential of item.credentials ?? []) {
        const ref = buildHarnessRef('provider-credential', `${item.ref}:${credential.id}`);
        await this.refs.registerMapping({
          projectId,
          entityType: 'provider-credential',
          harnessRef: ref,
          localId: this.requiredMapping(credentialIds, ref, 'provider credential'),
          remoteRef: ref,
        });
      }
    }
    for (const item of snapshot.harness.models) {
      const providerId = this.requiredMapping(ids, item.providerRef, 'model provider');
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const mapped = existingId ? await modelsRepository?.findById(existingId) : null;
      const existing = mapped?.provider?.id === providerId ? mapped : null;
      const payload = {
        name: item.name,
        supportsTools: item.supportsTools,
        interactionKind: item.interactionKind,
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
    // Allocate every model identity before wiring fallback steps so input order is irrelevant.
    for (const item of snapshot.harness.models) {
      if (item.executionSequence === undefined && item.routerConfig === undefined) continue;
      await modelsRepository!.update(this.requiredMapping(ids, item.ref, 'custom model'), {
        executionSequence: item.executionSequence == null ? null : this.importExecutionSequence(item.executionSequence, snapshot, ids, credentialIds),
        routerConfig: item.routerConfig
          ? {
              ...item.routerConfig,
              candidates: this.importExecutionSequence(
                item.routerConfig.candidates,
                snapshot,
                ids,
                credentialIds,
              ) as import('@/server/shared/types/custom-model-router').CustomModelRouterConfig['candidates'],
              decisionModel: this.importExecutionSequence(
                [item.routerConfig.decisionModel],
                snapshot,
                ids,
                credentialIds,
              )[0] as import('@/server/shared/types/custom-model-router').CustomModelRouterConfig['decisionModel'],
              ...(item.routerConfig.synthesisModel
                ? {
                    synthesisModel: this.importExecutionSequence(
                      [item.routerConfig.synthesisModel],
                      snapshot,
                      ids,
                      credentialIds,
                    )[0] as import('@/server/shared/types/custom-model-router').CustomModelRouterConfig['decisionModel'],
                  }
                : {}),
            }
          : null,
      });
    }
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
        defaultResponses: item.defaultResponses,
        ...normalizeAgentCapabilityModes({
          toolUseMode: item.toolUseMode,
          skillUseMode: item.skillUseMode,
          mcpUseMode: item.mcpUseMode,
        }),
        toolExecutionMode: item.toolExecutionMode,
        ...(item.injectSkillMarkdown !== undefined ? { injectSkillMarkdown: item.injectSkillMarkdown } : {}),
        ...(item.generativeUiEnabled !== undefined ? { generativeUiEnabled: item.generativeUiEnabled } : {}),
        ...(item.injectKnowledgeContext !== undefined ? { injectKnowledgeContext: item.injectKnowledgeContext } : {}),
        ...(item.injectProjectMemory !== undefined ? { injectProjectMemory: item.injectProjectMemory } : {}),
        ...(item.injectUserMemory !== undefined ? { injectUserMemory: item.injectUserMemory } : {}),
        ...(item.contextStrategy !== undefined ? { contextStrategy: item.contextStrategy } : {}),
        ...(item.ioProfile !== undefined ? { ioProfile: item.ioProfile } : existingId ? { ioProfile: null } : {}),
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: projectId as UUID,
        temperature: item.temperature ?? null,
        topP: item.topP ?? null,
        presencePenalty: item.presencePenalty ?? null,
        frequencyPenalty: item.frequencyPenalty ?? null,
        reasoningEffort: item.reasoningEffort ?? null,
        executionSequence: this.importExecutionSequence(item.executionSequence ?? [], snapshot, ids, credentialIds),
        model: item.modelRef
          ? ({
              id: this.requiredMapping(ids, item.modelRef, 'agent model'),
            } as never)
          : null,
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
      const mappedSkill = existingId ? await this.skills.findOne({ where: { id: existingId } }) : null;
      // Export can map a native system dependency. Import must create a project
      // copy rather than modify the shared source or move its package files.
      const existing = mappedSkill?.originProjectId === projectId && !mappedSkill.originCapabilityId ? mappedSkill : null;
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
      const existing = existingId ? await this.triggers.findOneByOrFail({ id: existingId, projectId }) : null;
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
      }
    }
    await this.applyProjectHooks(projectId, snapshot, ids, legacyBehaviorKeys);
    await this.projects.update(projectId, {
      name: resolveUniqueResourceName(snapshot.meta.name, await this.projects.findAll(), { excludedId: projectId }),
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

  private async applyProjectHooks(projectId: string, snapshot: ProjectSnapshot, ids: Map<string, string>, legacyBehaviorKeys: string[]): Promise<void> {
    const incoming = snapshot.harness.hooks ?? [];
    if (!incoming.length && !legacyBehaviorKeys.length) return;
    if (!this.projectHooks || !this.projectHookActions || !this.hookDiagnostics) {
      throw new NotFoundException('Hook repositories are unavailable for Harness v13 import');
    }
    const { hooks, diagnostics } = reconcilePortableProjectHooks([], incoming, this.availableHookRefs(snapshot, ids));
    await this.replaceHookDiagnostics(projectId, legacyBehaviorKeys, diagnostics);
    const retained = new Set<string>();
    for (const hook of hooks) {
      retained.add(await this.persistProjectHook(projectId, hook, ids));
    }
    const managed = (await this.projectHooks.find({ where: { ownerType: 'project', ownerId: projectId } })).filter(
      (row) => row.migrationSource?.kind === 'snapshot-hook',
    );
    const stale = managed.filter((row) => !retained.has(row.id)).map((row) => row.id);
    if (stale.length) await this.projectHooks.delete({ id: In(stale) });
  }

  private availableHookRefs(snapshot: ProjectSnapshot, ids: Map<string, string>): Set<string> {
    const available = new Set<string>([
      'user-memory',
      'project-memory',
      'knowledge',
      'vector',
      'file',
      'agents-md',
      'compression',
      'rtk',
      'retrieval:user-memory',
      'retrieval:project-memory',
      'retrieval:knowledge',
      'retrieval:vector',
      'retrieval:file',
      'retrieval:agents-md',
      'retrieval:project-chronicles',
      'transform:compression',
      'transform:rtk',
    ]);
    for (const [ref] of ids) available.add(ref);
    for (const item of snapshot.harness.plugins) available.add(item.ref);
    return available;
  }

  private async replaceHookDiagnostics(
    projectId: string,
    legacyBehaviorKeys: string[],
    diagnostics: Array<{ hookRef: string; actionRef?: string | null; code: string }>,
  ): Promise<void> {
    await this.hookDiagnostics!.delete({ sourceKind: 'portable-legacy-behavior', ownerId: projectId });
    for (const key of legacyBehaviorKeys) {
      await this.hookDiagnostics!.save(
        this.hookDiagnostics!.create({ sourceKind: 'portable-legacy-behavior', sourceId: key, code: 'HOOK_LEGACY_BEHAVIOR_UNSUPPORTED', ownerId: projectId }),
      );
    }
    await this.hookDiagnostics!.delete({ sourceKind: 'portable-project-hook', ownerId: projectId });
    for (const diagnostic of diagnostics) {
      await this.hookDiagnostics!.save(
        this.hookDiagnostics!.create({
          sourceKind: 'portable-project-hook',
          sourceId: `${diagnostic.hookRef}:${diagnostic.actionRef ?? 'hook'}`,
          code: diagnostic.code,
          ownerId: projectId,
        }),
      );
    }
  }

  private async persistProjectHook(
    projectId: string,
    hook: NonNullable<ProjectSnapshot['harness']['hooks']>[number],
    ids: Map<string, string>,
  ): Promise<string> {
    const source = { kind: 'snapshot-hook', id: hook.ref };
    const existing = (await this.projectHooks!.find({ where: { ownerType: 'project', ownerId: projectId } })).find(
      (row) => row.migrationSource?.kind === source.kind && row.migrationSource.id === source.id,
    );
    const definition = await this.projectHooks!.save(
      this.projectHooks!.create({
        ...(existing ?? {}),
        ownerType: 'project',
        ownerId: projectId,
        event: hook.event,
        resolution: hook.resolution,
        enabled: hook.enabled,
        order: hook.order,
        condition: hook.condition as never,
        revision: existing?.revision ?? 1,
        migrationSource: source,
      }),
    );
    await this.projectHookActions!.delete({ hookDefinitionId: definition.id });
    const actionIds = new Map(hook.actions.map((action) => [action.ref, randomUUID()]));
    for (const action of hook.actions) {
      await this.persistProjectHookAction(definition.id, action, actionIds, ids);
    }
    return definition.id;
  }

  private async persistProjectHookAction(
    definitionId: string,
    action: NonNullable<ProjectSnapshot['harness']['hooks']>[number]['actions'][number],
    actionIds: Map<string, string>,
    ids: Map<string, string>,
  ): Promise<void> {
    const referenceKey =
      {
        agent: 'agent',
        tool: 'tool',
        mcp: 'server',
        script: 'script',
        retrieval: 'source',
        transform: 'transform',
      }[action.kind] ?? null;
    const reference = action.reference
      ? {
          type: action.reference.type,
          id: ids.get(action.reference.ref) ?? this.localHookReference(action.reference),
        }
      : null;
    const config = {
      id: actionIds.get(action.ref)!,
      kind: action.kind,
      enabled: action.enabled,
      order: action.order,
      condition: action.condition,
      ...structuredClone(action.config),
      ...(referenceKey && reference ? { [referenceKey]: reference } : {}),
    };
    const failurePolicy =
      action.failurePolicy.kind === 'fallback' ? { kind: 'fallback' as const, actionId: actionIds.get(action.failurePolicy.actionId)! } : action.failurePolicy;
    await this.projectHookActions!.save(
      this.projectHookActions!.create({
        id: actionIds.get(action.ref),
        hookDefinitionId: definitionId,
        kind: action.kind,
        enabled: action.enabled,
        order: action.order,
        condition: action.condition as never,
        config: config as never,
        failurePolicy,
        revision: 1,
      }),
    );
  }

  private localHookReference(reference: { type: string; ref: string }): string {
    return (reference.type === 'retrieval' || reference.type === 'transform') && reference.ref.startsWith(`${reference.type}:`)
      ? reference.ref.slice(reference.type.length + 1)
      : reference.ref;
  }

  private async prepareSkillImports(projectId: string, project: ProjectEntity, snapshot: ProjectSnapshot) {
    const accepted = await this.skills.find({
      where: { originProjectId: projectId },
    });
    const names = new Map<string, string>();
    const changes: Array<{
      previousName?: string;
      nextName: string;
      projectId: string;
      name: string;
      skillId?: string;
      files: Array<{ path: string; content: string }>;
    }> = [];
    for (const item of snapshot.harness.skills) {
      this.skillMutations?.validatePortablePackage(item.files);
      const existingId = await this.refs.resolveMappedLocalId(projectId, item.ref);
      const mappedSkill = existingId ? await this.skills.findOne({ where: { id: existingId } }) : null;
      // Export can map a native system dependency. Import must create a project
      // copy rather than modify the shared source or move its package files.
      const existing = mappedSkill?.originProjectId === projectId && !mappedSkill.originCapabilityId ? mappedSkill : null;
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
        projectId, name, skillId: existing?.id,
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

  private importExecutionSequence(
    sequence: NonNullable<ProjectSnapshot['harness']['agents'][number]['executionSequence']>,
    snapshot: ProjectSnapshot,
    ids: Map<string, string>,
    credentialIds: Map<string, string>,
  ): ExecutionBackendEntry[] {
    return sequence.map((entry) => {
      const ref = snapshotExecutionBackendRef(entry);
      const id = this.requiredMapping(ids, ref, `execution ${entry.type}`) as UUID;
      if (entry.type === 'acp')
        return {
          type: 'acp',
          id,
          registryId: entry.registryId ?? snapshot.harness.acpProviders?.find((provider) => provider.ref === ref)?.registryId,
        };
      if (!entry.credentialId) return { type: 'model', id };
      const model = snapshot.harness.models.find((model) => model.ref === ref);
      if (!model) throw new BadRequestException('Uma seleção de chave exige a definição portátil do modelo e do provedor.');
      const credentialRef = buildHarnessRef('provider-credential', `${model.providerRef}:${entry.credentialId}`);
      return { type: 'model', id, credentialId: this.requiredMapping(credentialIds, credentialRef, 'model credential') as UUID };
    });
  }

  private requiredMapping(ids: Map<string, string>, ref: string, label: string): string {
    const id = ids.get(ref);
    if (!id) throw new NotFoundException(`Imported ${label} mapping is missing: ${ref}`);
    return id;
  }

  async describeAcpBindings(projectId: string, requirements: Array<{ ref: string; name: string; registryId?: string }>) {
    return Promise.all(
      requirements.map(async (requirement) => {
        const id = await this.refs.resolveMappedLocalId(projectId, requirement.ref);
        const local = id ? await this.acpProviders?.findOneBy({ id: id as UUID }) : null;
        return { ...requirement, localId: local?.id ?? null };
      }),
    );
  }

  private async resolveAcpBindings(projectId: string, snapshot: ProjectSnapshot, selected: Record<string, string>) {
    const refs = new Set([
      ...(snapshot.harness.acpProviders ?? []).map((item) => item.ref),
      ...[...snapshot.harness.agents, ...snapshot.harness.models].flatMap((owner) =>
        (owner.executionSequence ?? []).filter((entry) => entry.type === 'acp').map(snapshotExecutionBackendRef),
      ),
    ]);
    for (const ref of Object.keys(selected)) if (!refs.has(ref)) throw new BadRequestException(`ACP local binding is not referenced by this import: ${ref}`);
    const bindings = new Map<string, string>();
    for (const ref of refs) {
      const id = selected[ref] ?? (await this.refs.resolveMappedLocalId(projectId, ref));
      const local = id ? await this.acpProviders?.findOneBy({ id: id as UUID }) : null;
      if (!local)
        throw new BadRequestException(
          `Selecione uma conexão ACP local para o projeto: ${snapshot.harness.acpProviders?.find((item) => item.ref === ref)?.name ?? ref}`,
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
    for (const provider of snapshot.harness.providers) {
      const credentials = provider.credentials ?? [];
      if (new Set(credentials.map((credential) => credential.id)).size !== credentials.length) {
        throw new BadRequestException(`Snapshot provider credential IDs are duplicated: ${provider.ref}`);
      }
    }
    const reservedRefs = new Set(
      [
        ...snapshot.harness.providers,
        ...snapshot.harness.models,
        ...(snapshot.harness.acpProviders ?? []),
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
    const mcps = new Set(snapshot.harness.mcps.map((item) => item.ref));
    const skills = new Set(snapshot.harness.skills.map((item) => item.ref));
    const conversations = new Set(snapshot.conversations.items.map((item) => item.ref));
    const providers = new Set(snapshot.harness.providers.map((item) => item.ref));
    const models = new Set([...snapshot.harness.models, ...(snapshot.harness.modelRequirements ?? [])].map((item) => item.ref));
    const acpProviders = snapshot.harness.acpProviders ? new Set(snapshot.harness.acpProviders.map((item) => item.ref)) : null;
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
      if (agent.ioProfile?.response?.source.toolRef?.startsWith('tool:') && !tools.has(agent.ioProfile.response.source.toolRef)) {
        throw new NotFoundException(`Snapshot agent ioProfile tool ref is missing: ${agent.ioProfile.response.source.toolRef}`);
      }
      for (const requirement of agent.ioProfile?.integrationRequirements ?? []) {
        if (requirement.kind === 'tool' && requirement.ref.startsWith('tool:') && !tools.has(requirement.ref)) {
          throw new NotFoundException(`Snapshot agent ioProfile tool requirement ref is missing: ${requirement.ref}`);
        }
        if (requirement.kind === 'model' && requirement.ref.startsWith('model:') && !models.has(requirement.ref)) {
          throw new NotFoundException(`Snapshot agent ioProfile model requirement ref is missing: ${requirement.ref}`);
        }
      }
      for (const ref of agent.mcpRefs) if (!mcps.has(ref)) throw new NotFoundException(`Snapshot agent MCP ref is missing: ${ref}`);
      for (const ref of agent.skillRefs) if (!skills.has(ref)) throw new NotFoundException(`Snapshot agent skill ref is missing: ${ref}`);
    }
    for (const model of snapshot.harness.models) {
      if (!providers.has(model.providerRef)) throw new NotFoundException(`Snapshot model provider ref is missing: ${model.providerRef}`);
      const provider = snapshot.harness.providers.find((provider) => provider.ref === model.providerRef);
      if (
        (model.executionSequence?.length === 0 || (provider?.name === 'custom-models' && !model.executionSequence?.length)) &&
        !model.routerConfig &&
        !isLilkaFreeModel({ name: model.name, provider })
      ) {
        throw new BadRequestException('Um modelo personalizado precisa ter pelo menos uma etapa.');
      }
    }
    for (const owner of [...snapshot.harness.agents, ...snapshot.harness.models]) {
      const router = 'routerConfig' in owner ? owner.routerConfig : null;
      if (router && owner.executionSequence?.length) throw new BadRequestException('Um router não pode definir uma sequência.');
      if (
        router &&
        router.mode !== 'select' &&
        !router.synthesisModel &&
        snapshot.harness.models.find((model) => model.ref === snapshotExecutionBackendRef(router.decisionModel))?.interactionKind === 'choice'
      )
        throw new BadRequestException('Um decisor System 1 exige um modelo de síntese para mesclar respostas.');
      for (const entry of [
        ...(owner.executionSequence ?? []),
        ...(router ? [...router.candidates, router.decisionModel, ...(router.synthesisModel ? [router.synthesisModel] : [])] : []),
      ]) {
        const ref = snapshotExecutionBackendRef(entry);
        if (entry.type === 'acp') {
          if (entry.credentialId) throw new BadRequestException('Uma etapa ACP não pode selecionar uma chave de provedor.');
          if (acpProviders && !acpProviders.has(ref)) throw new NotFoundException(`Snapshot execution ACP ref is missing: ${ref}`);
          continue;
        }
        if (!models.has(ref)) throw new NotFoundException(`Snapshot execution model ref is missing: ${ref}`);
        const target = snapshot.harness.models.find((model) => model.ref === ref);
        const targetProvider = snapshot.harness.providers.find((provider) => provider.ref === target?.providerRef);
        if (router && targetProvider?.name === 'github-copilot-account') throw new BadRequestException('GitHub Copilot não oferece suporte a chamadas paralelas de router.');
        if (
          'providerRef' in owner &&
          (!target ||
            target.routerConfig != null ||
            target.executionSequence != null ||
            (target.interactionKind === 'choice' && entry !== router?.decisionModel) ||
            ['custom-models', 'lilka-free'].includes(targetProvider?.name ?? ''))
        ) {
          throw new BadRequestException('Uma etapa de modelo personalizado exige um modelo generativo concreto.');
        }
        if (!entry.credentialId) continue;
        const provider = targetProvider;
        if (!provider?.credentials?.some((credential) => credential.id === entry.credentialId)) {
          throw new BadRequestException(`Snapshot execution credential metadata is missing: ${ref}`);
        }
        if (
          target?.routerConfig != null ||
          target?.executionSequence != null ||
          target?.interactionKind === 'choice' ||
          ['custom-models', 'lilka-free', 'openai-account', 'github-copilot-account', 'ollama'].includes(provider.name)
        ) {
          throw new BadRequestException('Selecione a chave em cada etapa concreta do modelo personalizado.');
        }
      }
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
      'Legacy snapshot memory payload is not imported here; native project memory is reconciled from the Harness memory/ files',
    );
  }
}

function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}

function sameProviderEndpoint(local: string, incoming: string): boolean {
  try {
    return new URL(portableProviderBaseUrl(local)).href === new URL(portableProviderBaseUrl(incoming)).href;
  } catch {
    return local === incoming;
  }
}
