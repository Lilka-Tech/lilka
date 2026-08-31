import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/domain/repositories/agency-version.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { BrowseSessionEntity } from '@/server/lilka/browse-sessions/domain/entities/browse-session.entity';
import { CommandRepository } from '@/server/lilka/commands/domain/repositories/command.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { NativePluginService } from '@/server/lilka/plugins/domain/services/native-plugin.service';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { buildHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { redactProjectSnapshotText } from '@/server/shared/helpers/project-snapshot-security.helper';
import { PROJECT_SNAPSHOT_VERSION, type ProjectSnapshot, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRepository } from '../repositories/project.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';
import { snapshotGitOrigins } from '../services/project-git-origins.service';
import { SyncProjectGitOriginsUseCase } from './sync-project-git-origins.use-case';

const SECRET_PATTERN = /(?:api[_-]?key|secret|password|token|authorization|bearer|private[_-]?key|client[_-]?secret)\s*(?:=|:)/i;
const isSafeText = (value: string) => !SECRET_PATTERN.test(value);
function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}
type PortableTaskEntity = TaskEntity & { status: TaskStatus.COMPLETED | TaskStatus.FAILED | TaskStatus.CANCELLED };

/** Builds the portable, allowlisted V5 project package. Credential values are intentionally absent. */
@Injectable()
export class BuildProjectSnapshotUseCase {
  constructor(
    @InjectPinoLogger(BuildProjectSnapshotUseCase.name) private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agentRepository: AgentRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly memoryRepository: MemoryRepository,
    private readonly conversationRepository: ConversationRepository,
    private readonly commandRepository: CommandRepository,
    private readonly mcpRepository: McpRepository,
    private readonly skillRepository: SkillRepository,
    private readonly harnessRefs: HarnessRefResolverService,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
    @InjectRepository(TaskCommentEntity) private readonly comments: Repository<TaskCommentEntity>,
    @InjectRepository(ExecutionTraceEntity) private readonly traces: Repository<ExecutionTraceEntity>,
    @InjectRepository(BrowseSessionEntity) private readonly browserSessions: Repository<BrowseSessionEntity>,
    @InjectRepository(RecordingEntity) private readonly recordings: Repository<RecordingEntity>,
    @InjectRepository(TriggerEntity) private readonly triggers: Repository<TriggerEntity>,
    @InjectRepository(ImprovementProposalEntity) private readonly improvements: Repository<ImprovementProposalEntity>,
    @Optional() private readonly agencyVersionRepository?: AgencyVersionRepository,
    @Optional() private readonly syncProjectGitOriginsUseCase?: SyncProjectGitOriginsUseCase,
    @Optional() private readonly modelsRepository?: ModelsRepository,
    @Optional() private readonly providersRepository?: ProvidersRepository,
    @Optional() private readonly plugins?: NativePluginService,
  ) {}

  async execute(projectId: string): Promise<ProjectSnapshot> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);
    if (this.syncProjectGitOriginsUseCase) {
      await this.syncProjectGitOriginsUseCase.execute(projectId);
    }
    const refreshedProject = (await this.projectRepository.findById(projectId)) ?? project;
    const agents = await this.agentRepository.findAgentsByIds((project.linkedAgentIds ?? []) as UUID[]);
    const modelIds = unique(agents.flatMap((agent) => (agent.model?.id ? [agent.model.id] : [])));
    const models = this.modelsRepository ? await this.modelsRepository.findByIds(modelIds) : [];
    const providerIds = unique(models.map((model) => model.provider.id));
    const providers = this.providersRepository
      ? (await Promise.all(providerIds.map((id) => this.providersRepository?.findById(id)))).filter((provider) => provider != null)
      : [];
    const providerRefs = new Map(providers.map((provider) => [provider.id, buildHarnessRef('provider', provider.id)]));
    const modelRefs = new Map(models.map((model) => [model.id, buildHarnessRef('model', model.id)]));
    const agencies = await this.agencyRepository.findAgenciesByIds(
      (project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : [])) as UUID[],
    );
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
    const agentRefs = new Map<string, string>();
    const serializedAgents = await Promise.all(
      agents.map(async (agent) => {
        const ref = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'agent', agent.id);
        agentRefs.set(agent.id, ref);
        return {
          ref,
          name: agent.name,
          description: agent.description,
          emoji: agent.emoji ?? null,
          type: agent.type,
          systemPrompt: agent.systemPrompt ?? null,
          toolUseMode: agent.toolUseMode,
          skillUseMode: agent.skillUseMode,
          mcpUseMode: agent.mcpUseMode,
          toolExecutionMode: agent.toolExecutionMode,
          modelRef: agent.model?.id ? (modelRefs.get(agent.model.id) ?? null) : null,
          temperature: agent.temperature ?? null,
          topP: agent.topP ?? null,
          presencePenalty: agent.presencePenalty ?? null,
          frequencyPenalty: agent.frequencyPenalty ?? null,
          reasoningEffort: agent.reasoningEffort ?? null,
          executionSequence: agent.executionSequence?.length ? agent.executionSequence : undefined,
          // Internal tools are process-local capabilities. They are deliberately not advertised as portable permissions.
          toolPermissionRefs: [],
          mcpRefs: (agent.toolCallPermissions ?? []).flatMap((permission) =>
            permission.mcpId && mcpsById.has(permission.mcpId) ? [buildHarnessRef('mcp', permission.mcpId)] : [],
          ),
          skillRefs: (agent.toolCallPermissions ?? []).flatMap((permission) =>
            permission.skillId && skillsById.has(permission.skillId) ? [buildHarnessRef('skill', permission.skillId)] : [],
          ),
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
    const agencyRefs = new Map<string, string>();
    const serializedAgencies = await Promise.all(
      agencies.map(async (agency) => {
        const ref = await this.harnessRefs.getOrCreateHarnessRef(projectId, 'agency', agency.id);
        agencyRefs.set(agency.id, ref);
        const detailed = await this.agencyRepository.findById(agency.id);
        const versions = (await this.agencyVersionRepository?.findVersionsByAgency(agency.id)) ?? [];
        const stepRefs = new Map((detailed.steps ?? []).map((s) => [s.id, buildHarnessRef('tool', s.id)]));
        return {
          ref,
          name: detailed.name,
          description: detailed.description,
          emoji: detailed.emoji ?? null,
          outputFormat: detailed.outputFormat,
          versions: versions.map((version) => ({
            version: version.version,
            snapshotJson: sanitizeObject(version.snapshotJson as Record<string, unknown>) ?? {},
            isCurrent: version.isCurrent,
          })),
          steps: (detailed.steps ?? []).map((s) => ({
            ref: stepRefs.get(s.id) ?? buildHarnessRef('tool', s.id),
            name: s.name,
            description: s.description ?? null,
            order: s.order,
            stepKind: s.stepKind,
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
      ref: buildHarnessRef('mcp', m.id),
      name: m.name,
      tools: (m.tools ?? []).map((t) => ({ name: t.name, description: t.description, parametersSchema: t.parametersSchema })),
    }));
    const skills = [...skillsById.values()].map((s) => ({
      ref: buildHarnessRef('skill', s.id),
      name: s.name,
      description: s.description,
      files: (s.files ?? []).filter((f) => isSafeText(f.content)).map((f) => ({ path: f.path, content: f.content })),
    }));
    const memories = await this.memoryRepository.queryMemories({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });
    const scopeSetting = await this.memoryRepository.findScopeSetting({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });
    const memoryProfile = this.memoryRepository.findProfile
      ? await this.memoryRepository.findProfile({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId })
      : null;
    const conversations = await this.conversationRepository.findAllByProjectId(projectId as UUID);
    const conversationItems = await Promise.all(
      conversations.map(async (c) => {
        const full = await this.conversationRepository.findConversationById(c.id);
        return {
          ref: await this.harnessRefs.getOrCreateHarnessRef(projectId, 'conversation', c.id),
          title: full.title,
          kind: full.kind,
          surface: full.surface,
          targetRef: full.targetId ? ((full.kind === ConversationKind.AGENCY ? agencyRefs.get(full.targetId) : agentRefs.get(full.targetId)) ?? null) : null,
          targetName: full.targetName ?? null,
          pinned: full.pinned ?? false,
          updatedAt: full.updatedAt.toISOString(),
          messages: (full.messages ?? []).map((m) => ({
            ref: buildHarnessRef('message', m.id),
            role: m.role,
            content: m.content,
            input: m.input ?? null,
            output: m.output ?? null,
            createdAt: m.createdAt.toISOString(),
          })),
        };
      }),
    );
    // Shared packages contain history only. Live/pending work must never be resumed on a recipient machine.
    const tasks = (await this.tasks.find({ where: { projectId } })).filter(
      (task): task is PortableTaskEntity => task.status === TaskStatus.COMPLETED || task.status === TaskStatus.FAILED || task.status === TaskStatus.CANCELLED,
    );
    const taskRefs = new Map(tasks.map((t) => [t.id, buildHarnessRef('tool', t.id)]));
    const traces = await this.traces.find({ where: { projectId } });
    const traceRefs = new Map(traces.map((t) => [t.id, buildHarnessRef('tool', t.id)]));
    const taskIds = tasks.map((t) => t.id);
    const comments = taskIds.length ? await this.comments.createQueryBuilder('comment').where('comment.taskId IN (:...taskIds)', { taskIds }).getMany() : [];
    const snapshot: ProjectSnapshot = {
      schemaVersion: PROJECT_SNAPSHOT_VERSION,
      meta: {
        name: refreshedProject.name,
        emoji: refreshedProject.emoji ?? null,
        description: refreshedProject.description ?? null,
        useRtk: refreshedProject.useRtk ?? false,
        visibility: refreshedProject.visibility,
        linkedAgentRefs: serializedAgents.map((a) => a.ref),
        linkedAgencyRefs: serializedAgencies.map((a) => a.ref),
        remoteVersion: refreshedProject.remoteVersion,
        gitOrigins: snapshotGitOrigins(refreshedProject.gitOrigins),
      },
      harness: {
        plugins: this.plugins ? await this.plugins.portableRequirements(projectId, agentRefs) : [],
        providers: providers.map((provider) => ({
          ref: providerRefs.get(provider.id) ?? buildHarnessRef('provider', provider.id),
          name: provider.name,
          baseUrl: provider.baseUrl,
          authFields: (provider.authFields ?? []).map(({ target, name, prefix }) => ({ target, name, prefix: prefix ?? null })),
        })),
        models: models.map((model) => ({
          ref: modelRefs.get(model.id) ?? buildHarnessRef('model', model.id),
          providerRef: providerRefs.get(model.provider.id) ?? buildHarnessRef('provider', model.provider.id),
          name: model.name,
          supportsTools: model.supportsTools,
          supportsStreaming: model.supportsStreaming,
          contextWindow: model.contextWindow ?? null,
          inputModalities: model.inputModalities ?? [],
          outputModalities: model.outputModalities ?? [],
          remoteId: model.openRouterId ?? null,
          pricePerMTokensIn: model.pricePerMTokensIn ?? null,
          pricePerMTokensOut: model.pricePerMTokensOut ?? null,
        })),
        agents: serializedAgents,
        agencies: serializedAgencies,
        commands: serializedCommands,
        mcps,
        skills,
      },
      memories: {
        profile: memoryProfile
          ? {
              content: memoryProfile.content,
              active: memoryProfile.active,
              version: memoryProfile.version,
              source: memoryProfile.source ?? null,
              updatedAt: memoryProfile.updatedAt.toISOString(),
            }
          : null,
        entries: await Promise.all(
          memories.map(async (m) => ({
            ref: await this.harnessRefs.getOrCreateHarnessRef(projectId, 'memory', m.id),
            title: m.title,
            content: m.content,
            tags: m.tags ?? null,
            active: m.active,
            source: m.source ?? null,
            updatedAt: m.updatedAt.toISOString(),
          })),
        ),
        scopeSetting: scopeSetting
          ? { enabled: scopeSetting.enabled, maxContextEntries: scopeSetting.maxContextEntries, config: sanitizeObject(scopeSetting.config) }
          : null,
      },
      conversations: { items: conversationItems },
      tasks: {
        items: tasks.map((t) => ({
          ref: taskRefs.get(t.id) ?? buildHarnessRef('tool', t.id),
          type: t.type,
          status: t.status,
          input: t.input ?? null,
          output: t.output ?? null,
          agencyRef: t.agencyId ? (agencyRefs.get(t.agencyId) ?? null) : null,
          traceRef: t.debugTraceId ? (traceRefs.get(t.debugTraceId) ?? null) : null,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        })),
        comments: comments.map((c) => ({
          ref: buildHarnessRef('tool', c.id),
          taskRef: taskRefs.get(c.taskId) ?? buildHarnessRef('tool', c.taskId),
          type: c.type,
          authorType: c.authorType,
          authorName: c.authorName ?? null,
          body: c.body,
          evidence: (c.evidence ?? []).map((e) => ({ kind: e.kind, ref: e.ref, label: e.label })),
          createdAt: c.createdAt.toISOString(),
        })),
        traces: traces.map((t) => ({
          ref: traceRefs.get(t.id) ?? buildHarnessRef('tool', t.id),
          taskRef: t.taskId ? (taskRefs.get(t.taskId) ?? null) : null,
          conversationRef: t.conversationId ? buildHarnessRef('conversation', t.conversationId) : null,
          status: t.status,
          createdAt: t.createdAt.toISOString(),
          completedAt: t.completedAt?.toISOString() ?? null,
        })),
      },
      browserSessions: (await this.browserSessions.find({ where: { projectId } })).map((s) => ({
        ref: buildHarnessRef('tool', s.id),
        name: s.name,
        headless: s.headless,
        defaultForProject: s.defaultForScope,
        updatedAt: s.updatedAt.toISOString(),
      })),
      recordings: (await this.recordings.find({ where: { projectId } })).map((r) => ({
        ref: buildHarnessRef('tool', r.id),
        name: r.name,
        filename: localFilename(r.filename),
        durationMs: r.durationMs,
        fileSize: r.fileSize,
        sources: r.sources ?? [],
        createdAt: r.createdAt.toISOString(),
      })),
      triggers: (await this.triggers.find({ where: { projectId } })).map((t) => ({
        ref: buildHarnessRef('tool', t.id),
        type: t.type,
        name: t.name,
        agencyRef: t.agencyId ? (agencyRefs.get(t.agencyId) ?? null) : null,
        agentRef: t.agentId ? (agentRefs.get(t.agentId) ?? null) : null,
        sourceAgencyRef: t.sourceAgencyId ? (agencyRefs.get(t.sourceAgencyId) ?? null) : null,
        conversationRef: t.conversationId ? buildHarnessRef('conversation', t.conversationId) : null,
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
      improvements: (await this.improvements.find())
        .filter((i) => i.projectId === projectId || (i.targetId && (agentRefs.has(i.targetId) || agencyRefs.has(i.targetId))))
        .map((i) => ({
          ref: buildHarnessRef('tool', i.id),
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
      workspaces: { bundles: [], lineages: [], revisionSets: [], promotions: [] },
    };
    this.logger.info(`Built safe V5 project snapshot for ${projectId}`);
    return ProjectSnapshotSchema.parse(snapshot);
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
function localFilename(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? 'recording';
}
