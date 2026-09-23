import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { GuideService } from '@/server/lilka/guides/application/guide.service';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { SystemBehaviorSettingEntity } from '@/server/lilka/system-behaviors/domain/entities/system-behavior-setting.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CustomToolPackEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { buildHarnessRef, type HarnessRefType } from '@/server/shared/helpers/harness-ref.helper';
import {
  portableMessageContent,
  portableStreamParts,
  redactProjectSnapshotText,
  sanitizeHarnessPortableValue,
} from '@/server/shared/helpers/project-snapshot-security.helper';
import { mapConversationProcessingReferences } from '@/server/shared/portable/conversation-processing.schema';
import type { ToolArtifactV1 } from '@/server/shared/schemas/custom-tool.schema';
import { PROJECT_SNAPSHOT_VERSION, type ProjectSnapshot, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import type { BehaviorHookKey } from '@/server/shared/types/lifecycle-hook';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRepository } from '../repositories/project.repository';
import { ProjectWorkspaceSnapshotRepository } from '../repositories/project-workspace-snapshot.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';
import { snapshotGitOrigins } from '../services/project-git-origins.service';
import { SyncProjectGitOriginsUseCase } from './sync-project-git-origins.use-case';

const SECRET_PATTERN = /(?:api[_-]?key|secret|password|token|authorization|bearer|private[_-]?key|client[_-]?secret)\s*(?:=|:)/i;
const isSafeText = (value: string) => !SECRET_PATTERN.test(value);
function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}
type PortableTaskEntity = TaskEntity & {
  status: TaskStatus.COMPLETED | TaskStatus.FAILED | TaskStatus.CANCELLED;
};

/** Builds the portable, allowlisted V5 project package. Credential values are intentionally absent. */
@Injectable()
export class BuildProjectSnapshotUseCase {
  constructor(
    @InjectPinoLogger(BuildProjectSnapshotUseCase.name) private readonly logger: PinoLogger,
    @Inject(ProjectRepository) private readonly projectRepository: ProjectRepository,
    @Inject(AgentRepository) private readonly agentRepository: AgentRepository,
    @Inject(AgencyRepository) private readonly agencyRepository: AgencyRepository,
    @Inject(ConversationRepository) private readonly conversationRepository: ConversationRepository,
    @Inject(CommandRepository) private readonly commandRepository: CommandRepository,
    @Inject(McpRepository) private readonly mcpRepository: McpRepository,
    @Inject(SkillRepository) private readonly skillRepository: SkillRepository,
    @Inject(HarnessRefResolverService) private readonly harnessRefs: HarnessRefResolverService,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(TaskCommentEntity) private readonly comments: Repository<TaskCommentEntity>,
    @InjectRepository(ExecutionTraceEntity) private readonly traces: Repository<ExecutionTraceEntity>,
    @InjectRepository(TraceEventEntity) private readonly traceEvents: Repository<TraceEventEntity>,
    @InjectRepository(RecordingEntity) private readonly recordings: Repository<RecordingEntity>,
    @InjectRepository(TriggerEntity) private readonly triggers: Repository<TriggerEntity>,
    @InjectRepository(ImprovementProposalEntity) private readonly improvements: Repository<ImprovementProposalEntity>,
    @Optional() @Inject(AgencyVersionRepository) private readonly agencyVersionRepository?: AgencyVersionRepository,
    @Optional() @Inject(SyncProjectGitOriginsUseCase) private readonly syncProjectGitOriginsUseCase?: SyncProjectGitOriginsUseCase,
    @Optional() @Inject(ModelsRepository) private readonly modelsRepository?: ModelsRepository,
    @Optional() @Inject(ProvidersRepository) private readonly providersRepository?: ProvidersRepository,
    @Optional() @Inject(NativePluginService) private readonly plugins?: NativePluginService,
    @Optional() @InjectRepository(ToolEntity) private readonly customTools?: Repository<ToolEntity>,
    @Optional() @InjectRepository(CustomToolPackEntity) private readonly customToolPacks?: Repository<CustomToolPackEntity>,
    @Optional() private readonly workspaceSnapshots?: ProjectWorkspaceSnapshotRepository,
    @Optional() @InjectRepository(SystemBehaviorSettingEntity) private readonly behaviorSettings?: Repository<SystemBehaviorSettingEntity>,
    @Optional() @InjectRepository(BehaviorHookBindingEntity) private readonly behaviorHooks?: Repository<BehaviorHookBindingEntity>,
    @Optional() @InjectRepository(HookDefinitionEntity) private readonly projectHooks?: Repository<HookDefinitionEntity>,
    @Optional() @InjectRepository(MessageEntity) private readonly messages?: Repository<MessageEntity>,
    @Optional() private readonly guides?: GuideService,
    @Optional() @InjectRepository(AcpProviderEntity) private readonly cognitiveAcpProviders?: Repository<AcpProviderEntity>,
    @Optional() @Inject(KnowledgePortableService) private readonly knowledgePortable?: KnowledgePortableService,
  ) {}

  async execute(projectId: string, options: { includePortableKnowledge?: boolean; automaticSharing?: boolean } = {}): Promise<ProjectSnapshot> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    if (this.syncProjectGitOriginsUseCase) {
      await this.syncProjectGitOriginsUseCase.execute(projectId);
    }
    const refreshedProject = (await this.projectRepository.findById(projectId)) ?? project;
    const linkedAgents = await this.agentRepository.findAgentsByIds((project.linkedAgentIds ?? []) as UUID[]);
    // Behavior-owned agents (marker set) travel inside harness.behaviors, never as generic agents.
    const agents = linkedAgents.filter((agent) => !agent.behaviorKey);
    // Include the full authorized advisor closure so a portable primary never loses its helpers.
    const includedAgents = new Map(agents.map((agent) => [agent.id, agent]));
    for (let index = 0; index < agents.length; index++) {
      if (agents.length > 1000) throw new BadRequestException('Advisor dependency closure exceeds the snapshot limit');
      for (const permission of agents[index].toolCallPermissions ?? []) {
        if (!permission.advisorAgentId) continue;
        const advisor = includedAgents.get(permission.advisorAgentId) ?? (await this.agentRepository.findAgentById(permission.advisorAgentId as UUID));
        if (!advisor || advisor.behaviorKey || advisor.scopeProjectId !== projectId)
          throw new BadRequestException('Advisor dependency is missing or outside the exported project scope');
        if (includedAgents.has(advisor.id)) continue;
        includedAgents.set(advisor.id, advisor);
        agents.push(advisor);
      }
    }
    if (options.automaticSharing) {
      for (const agent of agents) {
        for (const permission of agent.toolCallPermissions ?? []) {
          const unsupported = permission.mcpId || (permission.toolId && permission.tool?.kind !== 'builtin');
          if (unsupported)
            throw new BadRequestException(
              `Automatic .agents sharing cannot preserve ${permission.kind} dependency on agent "${agent.name}"; remove the binding or keep this agent local`,
            );
        }
      }
    }
    const acpRefs = new Map<string, string>();
    const acpProviders: Array<{
      ref: string;
      name: string;
      registryId?: string;
    }> = [];
    for (const agent of agents)
      for (const entry of [...(agent.executionSequence ?? [])]) {
        if (entry.type !== 'acp' || acpRefs.has(entry.id)) continue;
        const provider =
          agent.resolvedExecutionSequence?.find((item) => item.type === 'acp' && item.id === entry.id)?.entity ??
          (agent.acpProvider?.id === entry.id ? agent.acpProvider : undefined) ??
          (await this.cognitiveAcpProviders?.findOneBy({ id: entry.id }));
        if (!provider?.name) throw new NotFoundException(`ACP backend is unavailable for export: ${entry.id}`);
        const ref = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'acp-provider', entry.id);
        acpRefs.set(entry.id, ref);
        acpProviders.push({
          ref,
          name: provider.name,
          ...(provider.registryId ? { registryId: provider.registryId } : {}),
        });
      }
    const projectBehaviorSettings = (await this.behaviorSettings?.find({ where: { projectId } })) ?? [];
    const parsePortableEngineRef = (entry: string) => {
      const [kind, id] = entry.split(':');
      if ((kind === 'model' || kind === 'acp') && id?.trim()) return { kind, id: id.trim() } as const;
      return null;
    };
    const policyEngineMap = new Map<string, { kind: 'model' | 'acp'; id: string }>();
    // A behavior's `prompts.agentId` under `executorKind: 'acp'` is semantically overloaded by key:
    // - 'agent-controller' resolves it as a cognitive ACP *provider* (engine {kind:'acp'}); it is
    //   portable as `acp-provider:<id>` and requires an ACP requirement + local binding on import.
    // - Every other behavior (context-compression, streaming-status, conversation-title, memory-*,
    //   self-improvement, chronicle, ...) resolves it as an *agent* id (AgentEntity), executed via
    //   the ACP stream. It is portable as an agent reference and must not become an ACP provider ref.
    const behaviorAgentIdReferences = new Set<string>();
    for (const setting of projectBehaviorSettings) {
      const prompts = setting.prompts ?? {};
      const add = (engine: { kind: 'model' | 'acp'; id: string }) => policyEngineMap.set(`${engine.kind}:${engine.id}`, engine);
      if (prompts.modelId?.trim()) add({ kind: 'model', id: prompts.modelId.trim() });
      if (prompts.executorKind === 'acp' && prompts.agentId?.trim()) {
        if (setting.behaviorKey === 'agent-controller') add({ kind: 'acp', id: prompts.agentId.trim() });
        else behaviorAgentIdReferences.add(prompts.agentId.trim());
      }
      for (const raw of `${prompts.engineRefs ?? ''},${prompts.deniedRefs ?? ''}`.split(',')) {
        const parsed = parsePortableEngineRef(raw.trim());
        if (parsed) add(parsed);
      }
    }
    const policyEngines = [...policyEngineMap.values()];
    // Agents referenced by an ACP-executor behavior (non-controller) travel as portable agents so
    // the recipient's behavior can rebind to the imported agent. They must be project-scoped and
    // conversable (not behavior-owned), matching the agent closure rules above.
    for (const behaviorAgentId of behaviorAgentIdReferences) {
      if (includedAgents.has(behaviorAgentId as UUID)) continue;
      const referenced = await this.agentRepository.findAgentById(behaviorAgentId as UUID).catch(() => null);
      if (!referenced || referenced.behaviorKey || referenced.scopeProjectId !== projectId)
        throw new BadRequestException('Behavior ACP executor references an agent that is missing or outside the exported project scope');
      includedAgents.set(referenced.id, referenced);
      agents.push(referenced);
    }
    const modelIds = unique(
      agents.flatMap((agent) => [
        ...(agent.model?.id ? [agent.model.id] : []),
        ...(agent.executionSequence ?? []).flatMap((entry) => (entry.type === 'model' ? [entry.id] : [])),
        ...policyEngines.filter((engine) => engine.kind === 'model').map((engine) => engine.id),
      ]),
    );
    const models = this.modelsRepository ? await this.modelsRepository.findByIds(modelIds) : [];
    const providerIds = unique(models.map((model) => model.provider.id));
    const providers = this.providersRepository
      ? (await Promise.all(providerIds.map((id) => this.providersRepository?.findById(id)))).filter((provider) => provider != null)
      : [];
    const providerRefs = new Map(
      await Promise.all(
        providers.map(async (provider) => [provider.id, await this.harnessRefs.getOrCreateHarnessRef(projectId, 'provider', provider.id)] as const),
      ),
    );
    const modelRefs = new Map(
      await Promise.all(models.map(async (model) => [model.id, await this.harnessRefs.getOrCreateHarnessRef(projectId, 'model', model.id)] as const)),
    );
    const linkedAgencies = await this.agencyRepository.findAgenciesByIds(
      (project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : [])) as UUID[],
    );
    // Behavior-owned agencies (marker set) travel inside harness.behaviors, never as generic agencies.
    const agencies = linkedAgencies.filter((agency) => !agency.behaviorKey);
    const behaviorAgencies = linkedAgencies.filter((agency) => agency.behaviorKey);
    const projectTools = this.customTools ? await this.customTools.find({ where: { projectId, kind: 'custom' } }) : [];
    const projectToolPacks = this.customToolPacks ? await this.customToolPacks.find({ where: { projectId } }) : [];
    const toolRefs = new Map(projectTools.flatMap((tool) => (tool.ref ? [[tool.id, tool.ref] as const] : [])));
    const builtinToolRequirements = [
      ...new Map(
        agents.flatMap((agent) =>
          (agent.toolCallPermissions ?? []).flatMap((permission) => {
            const tool = permission.tool;
            if (tool?.kind !== 'builtin') return [];
            const ref = `tool:builtin/${tool.name}`;
            toolRefs.set(tool.id, ref);
            return [[ref, { ref, name: tool.name }] as const];
          }),
        ),
      ).values(),
    ];
    const permittedMcpIds = unique(
      agents.flatMap((agent) => (agent.toolCallPermissions ?? []).flatMap((permission) => (permission.mcpId ? [permission.mcpId] : []))),
    );
    const permittedSkillIds = unique(
      agents.flatMap((agent) => (agent.toolCallPermissions ?? []).flatMap((permission) => (permission.skillId ? [permission.skillId] : []))),
    );
    const [permittedMcps, projectMcps, permittedSkills, projectSkills] = await Promise.all([
      this.mcpRepository.findByIds(permittedMcpIds),
      this.mcpRepository.findByOriginProjectId(projectId as UUID),
      this.skillRepository.findByIds(permittedSkillIds),
      this.skillRepository.findByOriginProjectId(projectId),
    ]);
    const mcpsById = new Map([...permittedMcps, ...projectMcps].map((mcp) => [mcp.id, mcp]));
    const skillsById = new Map([...permittedSkills, ...projectSkills].map((skill) => [skill.id, skill]));
    if (options.automaticSharing) {
      for (const agent of agents)
        for (const permission of agent.toolCallPermissions ?? []) {
          if (!permission.skillId) continue;
          const skill = skillsById.get(permission.skillId);
          if (!skill) throw new BadRequestException(`Automatic .agents sharing cannot resolve Skill dependency on agent "${agent.name}"`);
          if (skill.originProjectId !== projectId || skill.originCapabilityId)
            throw new BadRequestException(
              `Automatic .agents sharing requires a project-owned Skill for agent "${agent.name}"; clone the Skill into this project before sharing`,
            );
        }
    }
    const mcpRefs = await this.portableRefs(projectId, 'mcp', [...mcpsById.values()]);
    const skillRefs = await this.portableRefs(projectId, 'skill', [...skillsById.values()]);
    for (const engine of policyEngines) {
      if (engine.kind !== 'acp' || acpRefs.has(engine.id)) continue;
      const provider =
        (await this.cognitiveAcpProviders?.findOneBy({ id: engine.id as UUID })) ??
        agents.flatMap((agent) => agent.resolvedExecutionSequence ?? []).find((item) => item.type === 'acp' && item.id === engine.id)?.entity;
      if (!provider?.name) throw new NotFoundException(`ACP backend is unavailable for export: ${engine.id}`);
      const ref = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'acp-provider', engine.id);
      acpRefs.set(engine.id, ref);
      acpProviders.push({
        ref,
        name: provider.name,
        ...(provider.registryId ? { registryId: provider.registryId } : {}),
      });
    }
    const agentRefs = new Map<string, string>();
    for (const agent of agents) agentRefs.set(agent.id, await this.harnessRefs.getOrCreateHarnessRef(projectId, 'agent', agent.id));
    const serializedAgents = await Promise.all(
      agents.map(async (agent) => {
        const ref = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'agent', agent.id);
        agentRefs.set(agent.id, ref);
        return {
          ref,
          name: agent.name,
          description: agent.description,
          type: agent.type,
          systemPrompt: agent.systemPrompt ?? null,
          defaultResponses: agent.defaultResponses ?? [],
          toolUseMode: agent.toolUseMode,
          skillUseMode: agent.skillUseMode,
          mcpUseMode: agent.mcpUseMode,
          toolExecutionMode: agent.toolExecutionMode,
          injectSkillMarkdown: agent.injectSkillMarkdown,
          injectKnowledgeContext: agent.injectKnowledgeContext,
          ...(options.includePortableKnowledge && this.knowledgePortable
            ? {
                knowledgeLabRefs: await this.knowledgePortable.getPortableLabRefs(
                  projectId,
                  agent.knowledgeLabBindings?.map((binding) => binding.labId) ?? agent.knowledgeLabIds ?? [],
                ),
              }
            : {}),
          contextStrategy: agent.contextStrategy,
          modelRef: agent.model?.id ? (modelRefs.get(agent.model.id) ?? null) : null,
          temperature: agent.temperature ?? null,
          topP: agent.topP ?? null,
          presencePenalty: agent.presencePenalty ?? null,
          frequencyPenalty: agent.frequencyPenalty ?? null,
          reasoningEffort: agent.reasoningEffort ?? null,
          executionSequence: agent.executionSequence?.length
            ? agent.executionSequence.map((entry) =>
                entry.type === 'acp'
                  ? { ...entry, ref: acpRefs.get(entry.id)! }
                  : {
                      ...entry,
                      ref: modelRefs.get(entry.id) ?? buildHarnessRef('model', entry.id),
                    },
              )
            : undefined,
          // Definitions stay local; built-ins are rebound by their stable product name.
          toolPermissionRefs: (agent.toolCallPermissions ?? []).flatMap((permission) =>
            permission.toolId && toolRefs.has(permission.toolId) ? [toolRefs.get(permission.toolId) as string] : [],
          ),
          mcpRefs: (agent.toolCallPermissions ?? []).flatMap((permission) =>
            permission.mcpId && mcpsById.has(permission.mcpId) ? [mcpRefs.get(permission.mcpId)!] : [],
          ),
          skillRefs: (agent.toolCallPermissions ?? []).flatMap((permission) =>
            permission.skillId && skillsById.has(permission.skillId) ? [skillRefs.get(permission.skillId)!] : [],
          ),
          advisorBindings: (agent.toolCallPermissions ?? []).flatMap((permission) => {
            if (!permission.advisorAgentId) return [];
            const agentRef = agentRefs.get(permission.advisorAgentId);
            if (!agentRef) throw new BadRequestException('Advisor dependency was not included in the snapshot');
            return [{ agentRef, policy: permission.advisorPolicy ?? null }];
          }),
        };
      }),
    );
    const serializedCommands = await Promise.all(
      (await this.commandRepository.findAllCommands(projectId)).map(async (command) => ({
        ref: await this.harnessRefs.getOrCreateHarnessRef(projectId, 'command', command.id),
        name: command.name,
        description: command.description,
        inputTemplate: command.inputTemplate ? redactProjectSnapshotText(command.inputTemplate) : null,
      })),
    );
    const serializedGuides: ProjectSnapshot['harness']['guides'] = this.guides
      ? await Promise.all(
          (await this.guides.list(projectId)).map(async (guide) => {
            const guideContent = await this.guides?.content(guide);
            return {
              ref: await this.harnessRefs.getOrCreateHarnessRef(projectId, 'guide', guide.id),
              name: guide.name,
              description: guide.description,
              kind: guide.kind,
              sourceType: guide.sourceType,
              sourcePath: guide.sourcePath,
              content: guideContent ? redactProjectSnapshotText(guideContent) : '',
              loading: guide.loading,
              matchers: guide.matchers ?? { intents: [], paths: [], tools: [] },
              isPublic: guide.isPublic,
              audience: guide.audience,
              contentHash: guide.contentHash,
              version: guide.version,
              bindings: (guide.bindings ?? []).flatMap((binding) => {
                const agentRef = agentRefs.get(binding.agentId);
                return agentRef
                  ? [
                      {
                        agentRef,
                        mode: binding.mode,
                        alwaysLoadForAgent: binding.alwaysLoadForAgent,
                      },
                    ]
                  : [];
              }),
            };
          }),
        )
      : [];
    const agencyRefs = await this.portableRefs(projectId, 'agency', agencies);
    const stepRefsById = new Map<string, string>();
    const serializedAgencies = await Promise.all(
      agencies.map(async (agency) => {
        const ref = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'agency', agency.id);
        agencyRefs.set(agency.id, ref);
        const detailed = await this.agencyRepository.findById(agency.id);
        const versions = (await this.agencyVersionRepository?.findVersionsByAgency(agency.id)) ?? [];
        const processingPolicy = (value: unknown) =>
          mapConversationProcessingReferences(value, async (kind, id) =>
            kind === 'agent'
              ? (agentRefs.get(id) ?? null)
              : this.knowledgePortable
                ? ((await this.knowledgePortable.getPortableLabRefs(projectId, [id]))[0] ?? null)
                : null,
          );
        const stepRefs = await this.portableRefs(projectId, 'step', detailed.steps ?? []);
        for (const [stepId, stepRef] of stepRefs) stepRefsById.set(stepId, stepRef);
        return {
          ref,
          name: detailed.name,
          description: detailed.description,
          outputFormat: detailed.outputFormat,
          ...(detailed.conversationProcessing !== undefined ? { conversationProcessing: await processingPolicy(detailed.conversationProcessing) } : {}),
          entryStepRef: detailed.entryStepId ? (stepRefs.get(detailed.entryStepId) ?? null) : null,
          versions: await Promise.all(
            versions.map(async (version) => ({
              version: version.version,
              snapshotJson: await (async () => {
                const {
                  id: _id,
                  emoji: _legacyEmoji,
                  projectId: _project,
                  entryStepId,
                  parentAgencyId,
                  steps: _steps,
                  parentAgency: _parent,
                  ...configuration
                } = sanitizeObject(version.snapshotJson as Record<string, unknown>) ?? {};
                return {
                  ...configuration,
                  ...(configuration.conversationProcessing !== undefined
                    ? { conversationProcessing: await processingPolicy(configuration.conversationProcessing) }
                    : {}),
                  ...(entryStepId !== undefined
                    ? {
                        entryStepRef: typeof entryStepId === 'string' ? (stepRefs.get(entryStepId) ?? null) : null,
                      }
                    : {}),
                  ...(parentAgencyId !== undefined
                    ? {
                        parentAgencyRef: typeof parentAgencyId === 'string' ? (agencyRefs.get(parentAgencyId) ?? null) : null,
                      }
                    : {}),
                };
              })(),
              isCurrent: version.isCurrent,
            })),
          ),
          steps: (detailed.steps ?? []).map((s) => ({
            ref: stepRefs.get(s.id) ?? buildHarnessRef('step', s.id),
            name: s.name,
            description: s.description ?? null,
            stepKind: s.stepKind,
            curationStage: s.curationStage ?? null,
            agentRef: s.agentId ? (agentRefs.get(s.agentId) ?? null) : null,
            subAgencyRef: s.subAgencyId ? (agencyRefs.get(s.subAgencyId) ?? null) : null,
            allowedNextStepRefs: (s.allowedNextStepIds ?? []).map((id) => stepRefs.get(id as UUID)).filter((x): x is string => Boolean(x)),
            maxRetries: s.maxRetries,
            parentRef: s.parentId ? (stepRefs.get(s.parentId) ?? null) : null,
          })),
        };
      }),
    );
    const mcps = [...mcpsById.values()].map((m) => ({
      ref: mcpRefs.get(m.id)!,
      name: m.name,
      tools: (m.tools ?? []).map((t) => ({
        name: t.name,
        description: t.description,
        parametersSchema: t.parametersSchema,
      })),
    }));
    const skills = [...skillsById.values()].map((s) => ({
      ref: skillRefs.get(s.id)!,
      name: s.name,
      description: s.description,
      clonedFrom: s.clonedFromSkillId
        ? {
            sourceSkillId: s.clonedFromSkillId,
            version: s.clonedFromVersion ?? null,
            clonedAt: s.clonedAt?.toISOString() ?? null,
          }
        : null,
      files: (s.files ?? []).filter((f) => isSafeText(f.content)).map((f) => ({ path: f.path, content: f.content })),
    }));
    const projectTasks = await this.tasks.find({ where: { projectId } });
    const nonPrivateTaskIds = new Set(projectTasks.filter((task) => !task.triggerExecution?.curation).map((task) => task.id));
    const conversations = await this.conversationRepository.findAllByProjectId(projectId as UUID);
    const conversationRefs = await this.portableRefs(projectId, 'conversation', conversations);
    const conversationItems = await Promise.all(
      conversations.map(async (c) => {
        const full = await this.conversationRepository.findConversationById(c.id);
        return {
          ref: conversationRefs.get(c.id)!,
          title: full.title,
          kind: full.kind,
          surface: full.surface,
          targetRef: full.targetId ? ((full.kind === ConversationKind.AGENCY ? agencyRefs.get(full.targetId) : agentRefs.get(full.targetId)) ?? null) : null,
          targetName: full.targetName ?? null,
          pinned: full.pinned ?? false,
          updatedAt: (full.portableMetadataUpdatedAt ?? full.updatedAt).toISOString(),
          messages: await Promise.all(
            (full.messages ?? [])
              .filter((m) => !m.taskId || nonPrivateTaskIds.has(m.taskId))
              .map(async (m) => ({
                ref: await this.harnessRefs.getOrCreateHarnessRef(projectId, 'message', m.id),
                role: m.role,
                content: portableMessageContent(m.content),
                input: m.input ?? null,
                output: m.output ?? null,
                streamParts: portableStreamParts(m.streamParts),
                authorId: m.actorUserId ?? null,
                authorName: portableAuthorName(m.authorName),
                createdAt: m.createdAt.toISOString(),
              })),
          ),
        };
      }),
    );
    // Shared packages contain history only. Live/pending work must never be resumed on a recipient machine.
    const tasks = projectTasks.filter(
      (task): task is PortableTaskEntity =>
        !task.triggerExecution?.curation && (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.FAILED || task.status === TaskStatus.CANCELLED),
    );
    const taskRefs = await this.portableRefs(projectId, 'task', tasks);
    const traces = (await this.traces.find({ where: { projectId } })).filter((trace) => !trace.taskId || taskRefs.has(trace.taskId));
    const traceRefs = await this.portableRefs(projectId, 'trace', traces);
    const traceContentById = await this.buildTraceContent(traces.map((t) => t.id));
    const taskIds = tasks.map((t) => t.id);
    const taskAuthorById = await this.buildTaskAuthorMap(taskIds);
    const comments = taskIds.length ? await this.comments.createQueryBuilder('comment').where('comment.taskId IN (:...taskIds)', { taskIds }).getMany() : [];
    const commentRefs = await this.portableRefs(projectId, 'task-comment', comments);
    const recordings = await this.recordings.find({ where: { projectId } });
    const recordingRefs = await this.portableRefs(projectId, 'recording', recordings);
    // Behavior-owned schedules travel with their behavior structure. Exporting
    // them again as generic triggers loses the intentionally omitted agency ref.
    const projectTriggers = await this.triggers.find({ where: { projectId } });
    const triggerAgentIds = unique(projectTriggers.flatMap((trigger) => (trigger.agentId ? [trigger.agentId as UUID] : [])));
    const triggerAgencyIds = unique(projectTriggers.flatMap((trigger) => (trigger.agencyId ? [trigger.agencyId as UUID] : [])));
    const [triggerAgents, triggerAgencies] = await Promise.all([
      triggerAgentIds.length ? this.agentRepository.findAgentsByIds(triggerAgentIds) : [],
      triggerAgencyIds.length ? this.agencyRepository.findAgenciesByIds(triggerAgencyIds) : [],
    ]);
    const behaviorAgentIds = new Set(triggerAgents.filter((agent) => agent.behaviorKey).map((agent) => agent.id));
    const behaviorAgencyIds = new Set(triggerAgencies.filter((agency) => agency.behaviorKey).map((agency) => agency.id));
    // Older installs can still have an unmarked trigger whose actual target is
    // behavior-owned. Target identity, never its editable name, proves ownership.
    const triggers = projectTriggers.filter(
      (trigger) =>
        !trigger.behaviorKey &&
        !(trigger.agentId && behaviorAgentIds.has(trigger.agentId as UUID)) &&
        !(trigger.agencyId && behaviorAgencyIds.has(trigger.agencyId as UUID)),
    );
    const triggerRefs = await this.portableRefs(projectId, 'trigger', triggers);
    const improvements = (await this.improvements.find()).filter(
      (item) => item.projectId === projectId || (item.targetId && (agentRefs.has(item.targetId) || agencyRefs.has(item.targetId))),
    );
    const improvementRefs = await this.portableRefs(projectId, 'improvement', improvements);
    const snapshot: ProjectSnapshot = {
      schemaVersion: PROJECT_SNAPSHOT_VERSION,
      meta: {
        name: refreshedProject.name,
        emoji: refreshedProject.emoji ?? null,
        description: refreshedProject.description ?? null,
        useRtk: refreshedProject.useRtk ?? false,
        injectMemoryContext: refreshedProject.injectMemoryContext ?? true,
        visibility: refreshedProject.visibility,
        linkedAgentRefs: serializedAgents.map((a) => a.ref),
        linkedAgencyRefs: serializedAgencies.map((a) => a.ref),
        remoteVersion: refreshedProject.remoteVersion,
        gitOrigins: snapshotGitOrigins(refreshedProject.gitOrigins),
      },
      harness: {
        hooks: await this.serializeProjectHooks(projectId),
        guides: serializedGuides,
        behaviors: await Promise.all(
          projectBehaviorSettings.map(async (value) => {
            const key = value.behaviorKey as ProjectSnapshot['harness']['behaviors'][number]['key'];
            const hookRows =
              key === 'memory-extraction' || key === 'self-improvement' || key === 'chronicle'
                ? ((await this.behaviorHooks?.find({
                    where: { projectId, behaviorKey: key as BehaviorHookKey },
                    order: { sortOrder: 'ASC' },
                  })) ?? [])
                : [];
            const modelId = value.prompts.modelId;
            // The behavior model is only portable when it is already carried by the snapshot (an agent
            // references it). Otherwise the import falls back to no model override.
            const modelRef = modelId && modelRefs.has(modelId as never) ? (modelRefs.get(modelId as never) ?? null) : null;
            const prompts = Object.fromEntries(
              Object.entries(value.prompts).filter(
                ([promptKey]) =>
                  promptKey !== '__agentId' &&
                  promptKey !== 'prompt' &&
                  promptKey !== 'modelId' &&
                  // systemPrompt/taskPrompt are emitted as dedicated top-level fields; do not duplicate.
                  promptKey !== 'systemPrompt' &&
                  promptKey !== 'taskPrompt' &&
                  (key !== 'context-compression' || !['conversation', 'preflight', 'toolCalls'].includes(promptKey)),
              ),
            );
            // For every ACP-executor behavior except 'agent-controller', `prompts.agentId` is an
            // agent id (resolved at runtime via AgentEntity), not an ACP provider id. Emit it as the
            // portable agent reference so the import rebinds it to the recipient's local agent.
            // 'agent-controller' keeps its raw agentId: it is a cognitive ACP provider carried as an
            // `acp-provider:` requirement/binding instead.
            if (key !== 'agent-controller' && prompts.executorKind === 'acp' && typeof prompts.agentId === 'string' && prompts.agentId.trim()) {
              const agentRef = agentRefs.get(prompts.agentId.trim());
              if (!agentRef) throw new BadRequestException('Behavior ACP executor agent was not included in the snapshot');
              prompts.agentId = agentRef;
            }
            // Agency-backed behaviors carry their full portable structure (shared prompt, ordered
            // steps, trigger schedule) resolved from the behavior-owned agency/agent/trigger.
            const ownedAgency = behaviorAgencies.find((agency) => agency.behaviorKey === key);
            const structure = ownedAgency ? await this.serializeBehaviorStructure(ownedAgency.id, projectId, key) : null;
            return {
              ref: `behavior:${key}`,
              key,
              enabled: value.enabled,
              prompts,
              systemPrompt: value.prompts.systemPrompt ?? null,
              taskPrompt: value.prompts.taskPrompt ?? null,
              modelRef,
              // Behaviors are never backed by a conversable agent anymore.
              agentRef: null,
              sharedPrompt: structure?.sharedPrompt ?? null,
              steps: structure?.steps ?? [],
              triggerCron: structure?.triggerCron ?? null,
              triggerTimezone: structure?.triggerTimezone ?? null,
              triggerActive: structure?.triggerActive ?? false,
              hooks: hookRows.map((hook) => ({
                event: hook.event,
                kind: hook.kind,
                nativeKey: hook.nativeKey ?? null,
                name: hook.name,
                description: hook.description,
                enabled: hook.enabled,
                matcher: hook.matcher ?? null,
                handlers: hook.handlers ?? [],
                cronExpression: hook.cronExpression ?? null,
                timezone: hook.timezone ?? null,
                sortOrder: hook.sortOrder,
              })),
            };
          }),
        ),
        sessionContextHooks: (
          (await this.behaviorHooks?.find({
            where: { projectId, behaviorKey: 'session-context' },
            order: { sortOrder: 'ASC' },
          })) ?? []
        ).map((hook) => ({
          event: hook.event,
          kind: hook.kind,
          nativeKey: hook.nativeKey ?? null,
          name: hook.name,
          description: hook.description,
          enabled: hook.enabled,
          matcher: hook.matcher ?? null,
          handlers: hook.handlers ?? [],
          cronExpression: hook.cronExpression ?? null,
          timezone: hook.timezone ?? null,
          sortOrder: hook.sortOrder,
        })),
        acpProviders,
        plugins: this.plugins ? await this.plugins.portableRequirements(projectId, agentRefs) : [],
        providers: providers.map((provider) => ({
          ref: providerRefs.get(provider.id) ?? buildHarnessRef('provider', provider.id),
          name: provider.name,
          baseUrl: provider.baseUrl,
          billingMode: provider.billingMode,
          authFields: (provider.authFields ?? []).map(({ target, name, prefix }) => ({
            target,
            name,
            prefix: prefix ?? null,
          })),
        })),
        models: models.map((model) => ({
          ref: modelRefs.get(model.id) ?? buildHarnessRef('model', model.id),
          providerRef: providerRefs.get(model.provider.id) ?? buildHarnessRef('provider', model.provider.id),
          name: model.name,
          supportsTools: model.supportsTools,
          interactionKind: model.interactionKind,
          supportsStreaming: model.supportsStreaming,
          contextWindow: model.contextWindow ?? null,
          inputModalities: model.inputModalities ?? [],
          outputModalities: model.outputModalities ?? [],
          remoteId: model.openRouterId ?? null,
          pricePerMTokensIn: model.pricePerMTokensIn ?? null,
          pricePerMTokensOut: model.pricePerMTokensOut ?? null,
          pricePerMTokensCachedIn: model.pricePerMTokensCachedIn ?? null,
        })),
        agents: serializedAgents,
        ...(builtinToolRequirements.length ? { builtinToolRequirements } : {}),
        agencies: serializedAgencies,
        commands: serializedCommands,
        mcps,
        skills,
        tools: projectTools.flatMap((tool): ProjectSnapshot['harness']['tools'] => {
          if (!tool.ref || !tool.runtimeName || !tool.version || !tool.digest || !tool.permissionManifest || !tool.compatibility) return [];
          const origin = tool.origin as {
            type?: string;
            catalog?: 'public' | 'paid';
            listingId?: string;
            digest?: string;
          } | null;
          if (origin?.type === 'marketplace' && origin.listingId && origin.catalog) {
            return [
              {
                delivery: 'marketplace' as const,
                ref: tool.ref,
                name: tool.displayName ?? tool.name,
                runtimeName: tool.runtimeName,
                description: tool.description,
                version: tool.version,
                digest: tool.digest,
                catalog: origin.catalog,
                listingId: origin.listingId,
                permissions: tool.permissionManifest,
                compatibility: tool.compatibility as ProjectSnapshot['harness']['tools'][number] extends {
                  compatibility: infer T;
                }
                  ? T
                  : never,
                packRef: tool.packRef ?? null,
              },
            ];
          }
          if (!tool.executor) return [];
          return [
            {
              delivery: 'embedded' as const,
              artifact: {
                schemaVersion: 1 as const,
                type: 'tool' as const,
                ref: tool.ref,
                name: tool.displayName ?? tool.name,
                runtimeName: tool.runtimeName,
                description: tool.description,
                version: tool.version,
                inputSchema: tool.parametersSchema,
                outputSchema: tool.outputSchema,
                executor: tool.executor,
                permissions: tool.permissionManifest,
                compatibility: tool.compatibility as ToolArtifactV1['compatibility'],
                publisher: null,
                source: { type: 'local' as const },
              },
            },
          ];
        }),
        toolPacks: projectToolPacks
          .map((pack): ProjectSnapshot['harness']['toolPacks'][number] | null => {
            const origin = pack.origin as {
              type?: string;
              catalog?: 'public' | 'paid';
              listingId?: string;
            } | null;
            return origin?.type === 'marketplace' && origin.catalog && origin.listingId && pack.artifact
              ? {
                  delivery: 'marketplace' as const,
                  ref: pack.ref,
                  name: pack.name,
                  description: pack.description,
                  version: pack.version,
                  digest: pack.digest,
                  catalog: origin.catalog,
                  listingId: origin.listingId,
                  permissions: pack.artifact.permissions,
                  compatibility: pack.artifact.compatibility,
                }
              : pack.artifact
                ? { delivery: 'embedded' as const, artifact: pack.artifact }
                : null;
          })
          .filter((item): item is NonNullable<typeof item> => item !== null),
      },
      // Dual-memory stores live at the project boundary and are versioned independently.
      // They are deliberately not duplicated into the Lilka project snapshot payload.
      memories: { profile: null, entries: [], scopeSetting: null },
      conversations: { items: conversationItems },
      tasks: {
        items: tasks.map((t) => ({
          ref: taskRefs.get(t.id) ?? buildHarnessRef('task', t.id),
          type: t.type,
          status: t.status,
          input: t.input ?? null,
          output: t.output ?? null,
          authorId: taskAuthorById.get(t.id)?.authorId ?? t.userProfileId ?? null,
          authorName: portableAuthorName(taskAuthorById.get(t.id)?.authorName ?? null),
          agencyRef: t.agencyId ? (agencyRefs.get(t.agencyId) ?? null) : null,
          traceRef: t.debugTraceId ? (traceRefs.get(t.debugTraceId) ?? null) : null,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        })),
        comments: comments.map((c) => ({
          ref: commentRefs.get(c.id)!,
          taskRef: taskRefs.get(c.taskId) ?? buildHarnessRef('task', c.taskId),
          stepRef: c.stepId ? (stepRefsById.get(c.stepId) ?? null) : null,
          attempt: c.attempt ?? null,
          authorType: c.authorType,
          authorName: c.authorName ?? null,
          body: c.body,
          evidence: (c.evidence ?? []).map((e) => ({
            kind: e.kind,
            ref: e.ref,
            label: e.label,
          })),
          executionScope: c.executionScope
            ? {
                agencyRef: c.executionScope.agencyId ? (agencyRefs.get(c.executionScope.agencyId) ?? null) : null,
                stepVisitId: c.executionScope.stepVisitId,
                invocationPath: c.executionScope.invocationPath.map((scope) => ({
                  agencyRef: agencyRefs.get(scope.agencyId) ?? buildHarnessRef('agency', scope.agencyId),
                  agencyName: scope.agencyName,
                  wrapperStepRef: stepRefsById.get(scope.wrapperStepId) ?? buildHarnessRef('step', scope.wrapperStepId),
                  wrapperStepName: scope.wrapperStepName,
                  wrapperVisitId: scope.wrapperVisitId,
                  wrapperAttempt: scope.wrapperAttempt,
                })),
              }
            : null,
          createdAt: c.createdAt.toISOString(),
        })),
        traces: traces.map((t) => ({
          ref: traceRefs.get(t.id) ?? buildHarnessRef('trace', t.id),
          taskRef: t.taskId ? (taskRefs.get(t.taskId) ?? null) : null,
          conversationRef: t.conversationId ? (conversationRefs.get(t.conversationId) ?? null) : null,
          status: t.status,
          createdAt: t.createdAt.toISOString(),
          completedAt: t.completedAt?.toISOString() ?? null,
          content: traceContentById.get(t.id),
        })),
      },
      recordings: recordings.map((r) => ({
        ref: recordingRefs.get(r.id)!,
        name: r.name,
        filename: localFilename(r.filename),
        durationMs: r.durationMs,
        fileSize: r.fileSize,
        sources: r.sources ?? [],
        createdAt: r.createdAt.toISOString(),
      })),
      triggers: triggers.map((t) => ({
        ref: triggerRefs.get(t.id)!,
        type: t.type,
        name: t.name,
        agencyRef: t.agencyId ? (agencyRefs.get(t.agencyId) ?? null) : null,
        agentRef: t.agentId ? (agentRefs.get(t.agentId) ?? null) : null,
        sourceAgencyRef: t.sourceAgencyId ? (agencyRefs.get(t.sourceAgencyId) ?? null) : null,
        conversationRef: t.conversationId ? (conversationRefs.get(t.conversationId) ?? null) : null,
        isActive: t.isActive,
        folderPath: t.folderPath,
        watchForAdditions: t.watchForAdditions,
        watchForModifications: t.watchForModifications,
        filePattern: relativePattern(t.filePattern),
        cronExpression: t.cronExpression,
        timezone: t.timezone,
        resumePrompt: t.resumePrompt,
        runOnce: t.runOnce,
        idleDuration: t.idleDuration,
      })),
      improvements: improvements.map((i) => ({
        ref: improvementRefs.get(i.id)!,
        targetType: i.targetType,
        targetRef: i.targetId ? (agentRefs.get(i.targetId) ?? agencyRefs.get(i.targetId) ?? null) : null,
        title: i.title,
        rationale: i.rationale,
        proposedChange: sanitizeObject(i.proposedChange),
        validationPlan: i.validationPlan,
        riskAssessment: i.riskAssessment,
        status: i.status,
        createdAt: i.createdAt.toISOString(),
        updatedAt: i.updatedAt.toISOString(),
      })),
      workspaces: (await this.workspaceSnapshots?.snapshot(projectId)) ?? {
        bundles: [],
        lineages: [],
        revisionSets: [],
        promotions: [],
      },
    };
    snapshot.meta.referenceAliases = await this.harnessRefs.legacyEventAliases(projectId);
    this.logger.info(`Built safe V${PROJECT_SNAPSHOT_VERSION} project snapshot for ${projectId}`);
    return ProjectSnapshotSchema.parse(snapshot);
  }

  private async serializeProjectHooks(projectId: string): Promise<NonNullable<ProjectSnapshot['harness']['hooks']>> {
    if (!this.projectHooks) return [];
    const rows = await this.projectHooks.find({
      where: { ownerType: 'project', ownerId: projectId },
      relations: { actions: true },
      order: { order: 'ASC', id: 'ASC', actions: { order: 'ASC', id: 'ASC' } },
    });
    return Promise.all(
      rows.map(async (row, hookIndex) => {
        const hookRef = row.migrationSource
          ? `hook:migrated/${row.migrationSource.kind}/${row.migrationSource.id}`
          : `hook:project/${row.boundary}/${row.phase}/${row.resolution}/${row.order}/${hookIndex}`;
        const actionRefs = new Map(row.actions.map((action, index) => [action.id, `${hookRef}/action/${action.order}/${index}`]));
        return {
          ref: hookRef,
          event: { boundary: row.boundary, phase: row.phase },
          resolution: row.resolution,
          enabled: row.enabled,
          order: row.order,
          condition: row.condition as never,
          migrationSource: row.migrationSource ? { kind: row.migrationSource.kind, ref: `source:${row.migrationSource.kind}/${row.migrationSource.id}` } : null,
          actions: await Promise.all(
            row.actions.map(async (action) => {
              const config = structuredClone(action.config) as Record<string, unknown> & { kind: string };
              const referenceKey = action.kind === 'agent' ? 'agent' : action.kind === 'tool' ? 'tool' : action.kind === 'mcp' ? 'server' : action.kind === 'script' ? 'script' : action.kind === 'retrieval' ? 'source' : action.kind === 'transform' ? 'transform' : null;
              const localReference = referenceKey ? (config[referenceKey] as { type: 'agent' | 'tool' | 'mcp' | 'script' | 'retrieval' | 'transform'; id: string } | undefined) : undefined;
              let reference = localReference ? { type: localReference.type, ref: localReference.id } : null;
              if (localReference && ['agent', 'tool', 'mcp'].includes(localReference.type)) {
                const refType = localReference.type === 'agent' ? 'agent' : localReference.type === 'tool' ? 'tool' : 'mcp';
                reference = { type: localReference.type, ref: await this.harnessRefs.getOrCreateHarnessRef(projectId, refType, localReference.id) };
              }
              delete config.id;
              delete config.enabled;
              delete config.order;
              delete config.condition;
              if (referenceKey) delete config[referenceKey];
              return {
                ref: actionRefs.get(action.id)!,
                kind: action.kind,
                enabled: action.enabled,
                order: action.order,
                condition: action.condition as never,
                reference,
                config: config as never,
                failurePolicy:
                  action.failurePolicy.kind === 'fallback'
                    ? { kind: 'fallback' as const, actionId: actionRefs.get(action.failurePolicy.actionId)! }
                    : action.failurePolicy,
              };
            }),
          ),
        };
      }),
    );
  }

  /**
   * Serializes the portable structure of a behavior-owned agency: ordered steps, the shared agent
   * prompt applied to all steps, and the cron trigger schedule. Excluded from the generic agency list.
   */
  private async serializeBehaviorStructure(
    agencyId: string,
    projectId: string,
    behaviorKey: string,
  ): Promise<{
    sharedPrompt: string | null;
    steps: Array<{
      name: string;
      description: string;
      maxRetries: number;
      curationStage: 'classify' | 'operational' | 'investigative' | 'summary' | 'chronicle' | null;
    }>;
    triggerCron: string | null;
    triggerTimezone: string | null;
    triggerActive: boolean;
  }> {
    const detailed = await this.agencyRepository.findById(agencyId as UUID);
    const ordered = (detailed.steps ?? []).filter((step) => !step.parentId && step.stepKind !== 'final' && step.stepKind !== 'fail');
    const sharedAgentId = ordered.find((step) => step.agentId)?.agentId ?? null;
    const sharedAgent = sharedAgentId ? (await this.agentRepository.findAgentsByIds([sharedAgentId as UUID]))[0] : null;
    const trigger = (await this.triggers.find({ where: { behaviorKey, projectId } as never })).find((item) => item.cronExpression != null) ?? null;
    return {
      sharedPrompt: sharedAgent?.systemPrompt ?? null,
      steps: ordered.map((step) => ({
        name: step.name,
        description: step.description ?? '',
        maxRetries: step.maxRetries ?? 1,
        curationStage: (step.curationStage ?? null) as 'classify' | 'operational' | 'investigative' | 'summary' | 'chronicle' | null,
      })),
      triggerCron: trigger?.cronExpression ?? null,
      triggerTimezone: trigger?.timezone ?? null,
      triggerActive: trigger?.isActive ?? false,
    };
  }

  private async portableRefs(projectId: string, type: HarnessRefType, items: readonly { id: string }[]): Promise<Map<string, string>> {
    return new Map(await Promise.all(items.map(async (item) => [item.id, await this.harnessRefs.getOrCreateHarnessRef(projectId, type, item.id)] as const)));
  }

  /**
   * Derives per-task authorship from the earliest user message of each task, so
   * the exported task carries the same frozen author the user saw at send time.
   * Falls back silently (empty map) when the message repository is unavailable.
   */
  private async buildTaskAuthorMap(taskIds: string[]): Promise<Map<string, { authorId: string | null; authorName: string | null }>> {
    const result = new Map<string, { authorId: string | null; authorName: string | null }>();
    if (!this.messages || taskIds.length === 0) return result;
    const rows = await this.messages
      .createQueryBuilder('message')
      .where('message.taskId IN (:...taskIds)', { taskIds })
      .andWhere('message.role = :role', { role: MessageRole.USER })
      .orderBy('message.taskId', 'ASC')
      .addOrderBy('message.createdAt', 'ASC')
      .getMany();
    for (const row of rows) {
      if (!row.taskId || result.has(row.taskId)) continue;
      result.set(row.taskId, {
        authorId: row.actorUserId ?? null,
        authorName: row.authorName ?? null,
      });
    }
    return result;
  }

  /**
   * Load the ordered execution activity for each trace and return a
   * secret-safe, size-bounded portable form. Historical only: the recipient
   * reads this to understand what happened, never to resume execution.
   */
  private async buildTraceContent(traceIds: string[]): Promise<Map<string, ProjectSnapshot['tasks']['traces'][number]['content']>> {
    const result = new Map<string, ProjectSnapshot['tasks']['traces'][number]['content']>();
    if (traceIds.length === 0) return result;
    const events = await this.traceEvents
      .createQueryBuilder('event')
      .where('event.traceId IN (:...traceIds)', { traceIds })
      .orderBy('event.traceId', 'ASC')
      .addOrderBy('event.sequence', 'ASC')
      .getMany();
    const byTrace = new Map<string, TraceEventEntity[]>();
    for (const event of events) {
      const list = byTrace.get(event.traceId) ?? [];
      list.push(event);
      byTrace.set(event.traceId, list);
    }
    for (const [traceId, traceEvents] of byTrace) {
      const content = traceEvents.map((event) => ({
        sequence: event.sequence,
        type: event.type,
        status: event.status ?? null,
        toolCallId: event.toolCallId ?? null,
        occurredAt: (event.occurredAt instanceof Date ? event.occurredAt : new Date(event.occurredAt)).toISOString(),
        payload: (event.payload ? sanitizeHarnessPortableValue(event.payload) : null) as Record<string, unknown> | null,
      }));
      // Drop the whole trace content when oversized rather than emit a partial,
      // misleading transcript; the trace reference itself is still exported.
      if (new TextEncoder().encode(JSON.stringify(content)).byteLength <= MAX_PORTABLE_TRACE_CONTENT_BYTES) result.set(traceId, content);
    }
    return result;
  }
}

function sanitizeObject(value: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!value) return null;
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, val]) => !/api[_-]?key|secret|token|password|authorization|credential/i.test(key) && (typeof val !== 'string' || isSafeText(val)),
    ),
  );
}
function relativePattern(pattern: string | null): string | null {
  return pattern && !pattern.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(pattern) ? pattern : null;
}
/** Exports an author display name only when it is short and secret-free. No avatar/photo is ever exported. */
function portableAuthorName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  if (!isSafeText(trimmed)) return null;
  return trimmed.slice(0, 200);
}
function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}

/** Per-trace ceiling for exported execution content to keep packages bounded. */
const MAX_PORTABLE_TRACE_CONTENT_BYTES = 256 * 1024;
