import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { MemoryRepository } from '@/server/lilka/memories/domain/repositories/memory.repository';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { buildHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { PROJECT_SNAPSHOT_VERSION, type ProjectSnapshotV2, ProjectSnapshotV2Schema } from '@/server/shared/schemas/project-snapshot.schema';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectRepository } from '../repositories/project.repository';
import { HarnessRefResolverService } from '../services/harness-ref-resolver.service';

@Injectable()
export class BuildProjectSnapshotUseCase {
  constructor(
    @InjectPinoLogger(BuildProjectSnapshotUseCase.name)
    private readonly logger: PinoLogger,
    private readonly projectRepository: ProjectRepository,
    private readonly agentRepository: AgentRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly memoryRepository: MemoryRepository,
    private readonly conversationRepository: ConversationRepository,
    private readonly mcpRepository: McpRepository,
    private readonly skillRepository: SkillRepository,
    private readonly harnessRefResolver: HarnessRefResolverService,
  ) {}

  async execute(projectId: string): Promise<ProjectSnapshotV2> {
    this.logger.info(`Building project snapshot V2 for ${projectId}`);

    const project = await this.projectRepository.findById(projectId);
    if (!project) throw new NotFoundException(`Project not found: ${projectId}`);

    const linkedAgentIds = project.linkedAgentIds ?? [];
    const linkedAgencyIds = project.linkedAgencyIds ?? (project.linkedAgencyId ? [project.linkedAgencyId] : []);

    // --- Collect agents with full relations ---
    const agentEntities = await this.agentRepository.findAgentsByIds(linkedAgentIds as UUID[]);

    // --- Deduplicate providers & models from agents ---
    const providerMap = new Map<string, { id: string; name: string; baseUrl: string; authFields?: Array<{ name: string }> }>();
    const modelMap = new Map<
      string,
      {
        id: string;
        name: string;
        providerId?: string;
        provider?: { id: string };
        supportsTools: boolean;
        supportsStreaming: boolean;
        contextWindow?: number | null;
        inputModalities?: string[] | null;
        outputModalities?: string[] | null;
        openRouterId?: string | null;
      }
    >();

    for (const agent of agentEntities) {
      const model = agent.model;
      if (!model) continue;
      if (!modelMap.has(model.id)) {
        modelMap.set(model.id, model);
      }
      const provider = model.provider;
      if (provider && !providerMap.has(provider.id)) {
        providerMap.set(provider.id, provider);
      }
    }

    // --- Collect MCPs & Skills ---
    const allMcps = await this.mcpRepository.findAll();
    const allSkills = await this.skillRepository.findAll();

    // --- Build refs ---
    const providerRefs = new Map<string, string>();
    const providers = await Promise.all(
      [...providerMap.values()].map(async (p) => {
        const ref = buildHarnessRef('provider', p.id);
        providerRefs.set(p.id, ref);
        return { ref, name: p.name, baseUrl: p.baseUrl, authFieldNames: (p.authFields ?? []).map((f) => f.name) };
      }),
    );

    const modelRefs = new Map<string, string>();
    const models = await Promise.all(
      [...modelMap.values()].map(async (m) => {
        const ref = buildHarnessRef('model', m.id);
        modelRefs.set(m.id, ref);
        const pid = m.providerId ?? m.provider?.id ?? '';
        return {
          ref,
          name: m.name,
          providerRef: providerRefs.get(pid) ?? '',
          supportsTools: m.supportsTools,
          supportsStreaming: m.supportsStreaming,
          contextWindow: m.contextWindow ?? null,
          inputModalities: m.inputModalities ?? null,
          outputModalities: m.outputModalities ?? null,
          openRouterId: m.openRouterId ?? null,
        };
      }),
    );

    const mcpRefs = new Map<string, string>();
    const mcps = allMcps.map((mcp) => {
      const ref = buildHarnessRef('mcp', mcp.id);
      mcpRefs.set(mcp.id, ref);
      return {
        ref,
        name: mcp.name,
        transport: mcp.transport,
        command: mcp.command ?? null,
        args: mcp.args ?? null,
        url: mcp.url ?? null,
        envKeys: Object.keys(mcp.envData ?? {}),
        tools: (mcp.tools ?? []).map((t) => ({ name: t.name, description: t.description, parametersSchema: t.parametersSchema })),
      };
    });

    const skillRefs = new Map<string, string>();
    const skills = allSkills.map((skill) => {
      const ref = buildHarnessRef('skill', skill.id);
      skillRefs.set(skill.id, ref);
      return { ref, name: skill.name, description: skill.description, files: (skill.files ?? []).map((f) => ({ path: f.path, content: f.content })) };
    });

    // --- Serialize agents V2 ---
    const agents = await Promise.all(
      agentEntities.map(async (agent) => {
        const ref = await this.harnessRefResolver.getOrCreateHarnessRef(projectId, 'agent', agent.id);
        const modelRef = agent.model ? (modelRefs.get(agent.model.id) ?? null) : null;
        const toolPermissionRefs = (agent.toolCallPermissions ?? []).filter((p) => p.toolId).map((p) => buildHarnessRef('tool', p.toolId!));
        const agentMcpRefs = (agent.toolCallPermissions ?? [])
          .filter((p) => p.mcpId)
          .map((p) => mcpRefs.get(p.mcpId!) ?? '')
          .filter(Boolean);

        return {
          ref,
          name: agent.name,
          description: agent.description,
          icon: agent.icon ?? null,
          image: agent.image ?? null,
          type: agent.type,
          systemPrompt: agent.systemPrompt ?? null,
          acpCommand: agent.acpCommand ?? null,
          acpArgs: agent.acpArgs ?? null,
          acpEnv: agent.acpEnv ?? null,
          toolUseMode: agent.toolUseMode,
          skillUseMode: agent.skillUseMode,
          mcpUseMode: agent.mcpUseMode,
          modelRef,
          temperature: agent.temperature ?? null,
          topP: agent.topP ?? null,
          presencePenalty: agent.presencePenalty ?? null,
          frequencyPenalty: agent.frequencyPenalty ?? null,
          reasoningEffort: agent.reasoningEffort ?? null,
          toolPermissionRefs,
          mcpRefs: agentMcpRefs,
          skillRefs: [],
        };
      }),
    );

    // --- Agencies ---
    const agencyEntities = await this.agencyRepository.findAgenciesByIds(linkedAgencyIds as UUID[]);
    const agencies = await Promise.all(
      agencyEntities.map(async (agency) => {
        const ref = await this.harnessRefResolver.getOrCreateHarnessRef(projectId, 'agency', agency.id);
        return { ref, name: agency.name, description: agency.description, icon: agency.icon ?? null, image: agency.image ?? null };
      }),
    );

    // --- Memories ---
    const memories = await this.memoryRepository.queryMemories({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });
    const scopeSetting = await this.memoryRepository.findScopeSetting({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });
    const memoryEntries = await Promise.all(
      memories.map(async (m) => ({
        ref: await this.harnessRefResolver.getOrCreateHarnessRef(projectId, 'memory', m.id),
        title: m.title,
        content: m.content,
        tags: m.tags ?? null,
        active: m.active,
        source: m.source ?? null,
        updatedAt: m.updatedAt.toISOString(),
      })),
    );

    // --- Conversations ---
    const conversations = await this.conversationRepository.findAllByProjectId(projectId as UUID);
    const conversationItems = await Promise.all(
      conversations.map(async (c) => {
        const full = await this.conversationRepository.findConversationById(c.id);
        const cRef = await this.harnessRefResolver.getOrCreateHarnessRef(projectId, 'conversation', c.id);
        const targetRef = full.targetId
          ? full.kind === ConversationKind.AGENCY
            ? await this.harnessRefResolver.getOrCreateHarnessRef(projectId, 'agency', full.targetId)
            : await this.harnessRefResolver.getOrCreateHarnessRef(projectId, 'agent', full.targetId)
          : null;
        const messages = (full.messages ?? []).map((msg) => ({
          ref: buildHarnessRef('message', msg.id),
          role: msg.role,
          content: msg.content,
          input: msg.input ?? null,
          output: msg.output ?? null,
          createdAt: msg.createdAt.toISOString(),
        }));
        return {
          ref: cRef,
          title: full.title,
          kind: full.kind,
          surface: full.surface,
          targetRef,
          targetName: full.targetName ?? null,
          pinned: full.pinned ?? false,
          updatedAt: full.updatedAt.toISOString(),
          messages,
        };
      }),
    );

    const snapshot: ProjectSnapshotV2 = {
      schemaVersion: PROJECT_SNAPSHOT_VERSION,
      meta: {
        name: project.name,
        icon: project.icon ?? null,
        image: project.image ?? null,
        description: project.description ?? null,
        visibility: project.visibility,
        linkedAgentRefs: agents.map((a) => a.ref),
        linkedAgencyRefs: agencies.map((a) => a.ref),
        remoteVersion: project.remoteVersion,
      },
      providers,
      models,
      mcps,
      skills,
      harness: { agents, agencies },
      memories: {
        entries: memoryEntries,
        scopeSetting: scopeSetting
          ? { enabled: scopeSetting.enabled, maxContextEntries: scopeSetting.maxContextEntries, config: scopeSetting.config ?? null }
          : null,
      },
      conversations: { items: conversationItems },
    };

    return ProjectSnapshotV2Schema.parse(snapshot);
  }
}
