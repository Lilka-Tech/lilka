import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { updateConversationState } from '@/server/lilka/conversations/domain/services/update-conversation-state';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions';
import type { ActionExecutionResult, RuntimeAction } from '@/server/lilka/hooks/application/runtime';
import { RegisteredSkillScriptCatalog, validateScriptArguments } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';
import { type MemoryDegradation, renderMemoryScopeInstructions } from '@/server/lilka/memories/domain/services/memory-context.types';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { type HookActionConfig, HookActionConfigSchema } from '@/server/shared/hooks';
import { resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import {
  CONTEXT_COMPRESSION_CONTRACT_ID,
  encodeCompressionPayload,
  parseCompressionAgentOutput,
} from '@/server/shared/specialized-agents/context-compression.contract';
import { materializeSpecializedAssistantOutput } from '@/server/shared/specialized-agents/materialize-agent-output';
import { assertSpecializedAgentPreflight } from '@/server/shared/specialized-agents/preflight';
import type { UUID } from '@/server/shared/types/uuid';
import { FileContentContract } from '../../domain/contracts/file-content.contract';
import { KnowledgeContextContract } from '../../domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from '../../domain/contracts/memory-context.contract';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';
import { encodeCompressionHookSelection } from '../../domain/services/compression-hook-selection';
import { HookContentStore } from '../../domain/services/hook-content-store';
import { type EmittableLifecycleEvent, resolveEventName } from '../../domain/services/stable-agent-lifecycle';
import { GenerateConversationStreamUseCase } from '../../domain/use-cases/generate-conversation-stream.use-case';

const NO_PROJECT_ID = '00000000-0000-0000-0000-000000000000';
const PROJECT_CHRONICLE_LIMIT = 5;

type DelegatedMemoryScope = 'none' | 'user' | 'project' | 'both' | undefined;

function wantsDelegatedMemory(requested: DelegatedMemoryScope, scope: 'user' | 'project', enabled?: boolean): boolean {
  return enabled !== false && (requested === scope || requested === 'both');
}

@Injectable()
export class HookLifecycleActionExecutor {
  constructor(
    private readonly dataSource: DataSource,
    private readonly scripts: RegisteredSkillScriptCatalog,
    private readonly worktrees: WorktreeService,
    private readonly moduleRef: ModuleRef,
    private readonly safety: WorkspaceCommandSafetyService,
    private readonly memories: MemoryContextContract,
    private readonly knowledge: KnowledgeContextContract,
    private readonly files: FileContentContract,
    private readonly content: HookContentStore,
    private readonly tools: ToolRegistryContract,
    private readonly customTools: CustomToolRuntimeService,
    private readonly discovery: ToolDiscoveryService,
    private readonly portableRoots: PortableRootResolver,
    private readonly portableFiles: PortableFilesystem,
    private readonly reactions: HookReactionDispatcher,
  ) {}

  execute(
    action: RuntimeAction,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const config = HookActionConfigSchema.parse(action.config);
    if (config.kind === 'retrieval') return this.executeRetrieval(config, event, scope, state);
    if (config.kind === 'command') return this.executeCommand(config, event, scope, state);
    if (config.kind === 'tool') return this.executeTool(config, event, scope, state);
    if (config.kind === 'mcp') return this.executeMcp(config, event, scope, state);
    if (config.kind === 'transform') return this.executeTransform(action, config, event, scope, state);
    if (config.kind === 'agent') return this.executeAgent(config, event, scope, state);
    if (config.kind === 'agency') return this.executeAgency(config, event, scope, state);
    if (config.kind === 'script') return this.executeScript(config, event, scope, state);
    throw new Error('HOOK_ACTION_UNAVAILABLE');
  }

  private async executeRetrieval(
    config: Extract<HookActionConfig, { kind: 'retrieval' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const context = state.context as { query?: string; cwd?: string } | undefined;
    if (config.source.id === 'agents-md')
      return this.loadAgentsInstructions(event, scope.project, context as { cwd?: string; conversationId?: string; taskId?: string } | undefined);
    if (await this.isRetrievalSuppressed(config.source.id, scope.agent, event.stationHarness)) return {};
    const query = config.queryTemplate.replaceAll('{{prompt}}', context?.query ?? '');
    const { value, section, warnings } = await this.resolveRetrievalSource(config.source.id, query, scope, Boolean(event.stationHarness));
    return {
      ...(warnings?.length ? { metadata: { memoryWarnings: warnings } } : {}),
      ...(value
        ? {
            effects: [
              {
                type: 'context.append',
                section,
                contentRef: this.content.put(value),
              },
            ],
          }
        : {}),
    };
  }

  /** Explicit memory hooks remain independent from principal injection outside a Line. */
  private async isRetrievalSuppressed(sourceId: string, agentId: string, station: EmittableLifecycleEvent['stationHarness']): Promise<boolean> {
    const { userMemory, projectMemory, knowledge } = station ?? {};
    if (sourceId === 'user-memory') return userMemory === false;
    if (['project-memory', 'project-chronicles'].includes(sourceId)) return projectMemory === false;
    if (!['knowledge', 'vector'].includes(sourceId)) return false;
    if (knowledge === false) return true;
    if (!agentId) return false;
    const agent = await this.dataSource.getRepository(AgentEntity).findOne({
      where: { id: agentId as UUID },
      select: { id: true, injectKnowledgeContext: true },
    });
    return agent?.injectKnowledgeContext === false;
  }

  private async resolveRetrievalSource(
    sourceId: string,
    query: string,
    scope: { user: string; project: string; agent: string },
    respectScopeInjection: boolean,
  ): Promise<{ value: string; section: 'memory' | 'knowledge' | 'files'; warnings?: MemoryDegradation[] }> {
    if (sourceId === 'user-memory' || sourceId === 'project-memory') {
      const userMemory = sourceId === 'user-memory';
      const bundle = await this.memories.buildContext({
        userProfileId: userMemory ? scope.user : null,
        projectId: userMemory ? null : (scope.project as UUID),
        query,
        retrieval: true,
        ...(respectScopeInjection ? { respectScopeInjection } : {}),
      });
      const selected = userMemory ? bundle.userMemory : bundle.projectMemory;
      return {
        value: selected
          ? `${userMemory ? 'USER memory retrieval (private; preferences that are not project facts)' : 'PROJECT memory retrieval (active project only)'}:\n${renderMemoryScopeInstructions(selected)}`
          : '',
        section: 'memory',
        ...(bundle.warnings?.length ? { warnings: bundle.warnings } : {}),
      };
    }
    if (sourceId === 'knowledge' || sourceId === 'vector') {
      const value = await this.knowledge.buildContext({
        agentId: scope.agent as UUID,
        projectId: scope.project as UUID,
        query,
      });
      return { value, section: 'knowledge' };
    }
    if (sourceId === 'project-chronicles')
      return { value: await this.loadProjectChronicles(scope.project, scope.user, respectScopeInjection), section: 'memory' };
    if (sourceId === 'file')
      return {
        value: await this.files.readText(query, scope.project),
        section: 'files',
      };
    throw new Error('HOOK_RETRIEVAL_SOURCE_UNAVAILABLE');
  }

  private async canReadProjectChronicles(projectId: string, principalId: string, respectScopeInjection: boolean): Promise<boolean> {
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as UUID });
    if (!project || (project.ownerId && project.ownerId !== principalId)) return false;
    if (respectScopeInjection && project.injectMemoryContext === false) return false;
    const setting = await this.dataSource.getRepository(HistorySettingEntity).findOne({
      where: { principalId, scopeType: 'project', scopeId: projectId },
      select: { id: true, chroniclesEnabled: true },
    });
    return Boolean(setting?.chroniclesEnabled);
  }

  /**
   * Renders the most recent project Chronicle days (latest revision per day) as a markdown timeline.
   * Yields an empty string (no effect) when there is no project or Chronicles are disabled for it.
   */
  private async loadProjectChronicles(projectId: string, principalId: string, respectScopeInjection: boolean): Promise<string> {
    if (!projectId || projectId === NO_PROJECT_ID) return '';
    const settings = this.moduleRef.get(UserSettingsContract, { strict: false });
    const isCurrentPrincipal = async () => resolvePrivateMemoryPrincipal(await settings.getOrCreateDefault()) === principalId;
    if (!(await isCurrentPrincipal())) return '';
    if (!(await this.canReadProjectChronicles(projectId, principalId, respectScopeInjection))) return '';
    // Several revisions can exist per day; over-fetch, then keep the newest revision of each day.
    const rows = await this.dataSource.getRepository(ChronicleEntity).find({
      where: { scopeType: MemoryStoreScopeType.PROJECT, scopeId: projectId },
      order: { localDate: 'DESC', revision: 'DESC' },
      take: PROJECT_CHRONICLE_LIMIT * 5,
    });
    const latestPerDay = new Map<string, ChronicleEntity>();
    for (const row of rows) if (!latestPerDay.has(row.localDate)) latestPerDay.set(row.localDate, row);
    const entries = [...latestPerDay.values()].slice(0, PROJECT_CHRONICLE_LIMIT).filter((row) => row.summary?.trim());
    if (!entries.length || !(await isCurrentPrincipal())) return '';
    return ['## Project chronicles (recent timeline)', '', ...entries.map((row) => `### ${row.localDate}\n${row.summary.trim()}`)].join('\n\n');
  }

  private async executeCommand(
    config: Extract<HookActionConfig, { kind: 'command' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const cwd = (await this.worktrees.listProjectWorktrees(scope.project)).workspacePath;
    const sandbox = this.safety.sandboxProcess(cwd);
    const stdin = this.resolveHookTemplate(config.inputTemplate, event, state);
    const result = await ExecHelper.execFile(sandbox.shell, [...sandbox.args, ...config.argv], {
      cwd,
      timeout: config.timeoutMs,
      maxBuffer: config.outputLimit,
      abortSignal: event.signal,
      env: { ...process.env, ...sandbox.env },
      ...(stdin ? { stdin } : {}),
    });
    if (result.exitCode !== 0) throw new Error('HOOK_PROCESS_NON_ZERO_EXIT');
    return {};
  }

  private async executeTool(
    config: Extract<HookActionConfig, { kind: 'tool' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const tool = await this.dataSource.getRepository(ToolEntity).findOneBy({ id: config.tool.id });
    const permitted = await this.dataSource.getRepository(ToolCallPermissionEntity).exist({
      where: {
        agentId: scope.agent as UUID,
        kind: ToolCallPermissionKind.TOOL,
        toolId: config.tool.id as UUID,
      },
    });
    if (!tool || !permitted || (tool.projectId && tool.projectId !== scope.project)) throw new Error('HOOK_TOOL_NOT_AUTHORIZED');
    const definition = tool.kind === 'custom' ? await this.customTools.definition(tool, scope.project, new Set([tool.ref ?? ''])) : this.tools.get(tool.name);
    if (!definition?.execute) throw new Error('HOOK_TOOL_UNAVAILABLE');
    const payload = this.parseHookJsonTemplate(config.inputTemplate, event, state);
    const result =
      tool.kind === 'custom'
        ? await definition.execute(payload, event.signal, {
            projectId: scope.project,
            agentId: scope.agent,
            conversationId: event.conversationId,
            taskId: event.taskId,
          })
        : await this.discovery.execute(tool.name, payload, [tool.name], event.signal, [], {
            executionScope: { projectId: scope.project, agentId: scope.agent, conversationId: event.conversationId, taskId: event.taskId },
          });
    assertHookToolResult(result);
    if (event.boundary === 'tool' && event.phase === 'after') {
      const filtered = extractFilteredHookToolOutput(result);
      if (filtered.trim()) {
        return {
          identity: { toolId: tool.id },
          effects: [{ type: 'tool.output.patch', patch: buildToolOutputPatch(state.toolOutput, filtered) }],
        };
      }
    }
    return { identity: { toolId: tool.id } };
  }

  private async executeMcp(
    config: Extract<HookActionConfig, { kind: 'mcp' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const mcp = await this.dataSource.getRepository(McpEntity).findOneBy({ id: config.server.id as UUID });
    const permitted = await this.dataSource.getRepository(ToolCallPermissionEntity).exist({
      where: {
        agentId: scope.agent as UUID,
        kind: ToolCallPermissionKind.MCP,
        mcpId: config.server.id as UUID,
      },
    });
    if (!mcp || !permitted || (mcp.originProjectId && mcp.originProjectId !== scope.project)) throw new Error('HOOK_MCP_NOT_AUTHORIZED');
    const result = await this.discovery.executeMcp(config.toolName, this.parseHookJsonTemplate(config.inputTemplate, event, state), [mcp.name], event.signal);
    assertHookToolResult(result);
    return {};
  }

  private async executeTransform(
    action: RuntimeAction,
    config: Extract<HookActionConfig, { kind: 'transform' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    _state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    if (config.transform.id === 'memory-extraction') {
      return this.dispatchMemoryExtraction(action, config, event, scope);
    }
    if (config.transform.id === 'compression') {
      if (event.operationKind !== 'compression') return {};
      return {
        effects: [
          {
            type: 'context.replace',
            target: 'messages',
            contentRef: this.content.put(encodeCompressionHookSelection(config.config)),
          },
        ],
      };
    }
    throw new Error('HOOK_TRANSFORM_UNAVAILABLE');
  }

  private async dispatchMemoryExtraction(
    action: RuntimeAction,
    config: Extract<HookActionConfig, { kind: 'transform' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
  ): Promise<ActionExecutionResult> {
    if (event.boundary !== 'turn' || event.phase !== 'after' || event.trigger !== 'conversation') return {};
    const revision = action.revision;
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) throw new Error('HOOK_MEMORY_REVISION_REQUIRED');
    const runId = event.runId ?? event.operationId;
    const target = memoryExtractionTarget(config.config.scope, event.projectId, scope.user);
    const engineInput = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: target.type === 'project' ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER, id: target.id },
      project: target.type === 'project' ? await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: target.id as never }) : undefined,
    };
    const engines = this.moduleRef.get(MemoryEngineStoreService, { strict: false });
    const engineRun = await engines.beginRun(engineInput, {
      originKey: `hook:${runId}:${config.id}:${revision}`,
      principalId: scope.user,
      originRunId: runId,
      kind: 'extraction',
    });
    if (!engineRun.snapshot.configuration.enabled || !engineRun.snapshot.document.stages.some((stage) => stage.kind === 'extraction')) return {};
    await this.moduleRef.get(HistoryCurationService, { strict: false }).captureEngineExecutor(engineInput, engineRun.id);
    await this.reactions.enqueue({
      id: randomUUID(),
      hookExecutionId: runId,
      actionId: config.id,
      actionSnapshot: {
        kind: 'memory-extraction',
        engineRunId: engineRun.id,
        config: structuredClone(config),
        revision,
        scope: { ...scope },
        target,
      },
    });
    return {};
  }

  private async executeAgent(
    config: Extract<HookActionConfig, { kind: 'agent' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    if (event.signal?.aborted) throw new Error('HOOK_AGENT_ACTION_CANCELLED');
    const reference = config.agent as { id: string };
    const target = await this.dataSource.getRepository(AgentEntity).findOneBy({ id: reference.id as UUID });
    if (!target || (target.scopeProjectId && target.scopeProjectId !== scope.project)) throw new Error('HOOK_AGENT_NOT_FOUND');
    await this.assertSpecializedAgentReady(target, config.engineSource === 'conversation' ? 'conversation' : 'agent', event);
    const path = event.actionPath ?? [scope.agent];
    if (path.includes(reference.id) || path.length >= 8) throw new Error('HOOK_AGENT_RECURSION');
    const explicitModel = config.model ? await this.dataSource.getRepository(ModelEntity).findOneBy({ id: config.model.id as UUID }) : null;
    if (config.model && !explicitModel) throw new Error('HOOK_MODEL_NOT_FOUND');
    const basePrompt = this.agentPrompt(config.inputTemplate, event, state);
    const prompt = await this.withDelegatedMemory(basePrompt, config.memoryScope, scope, event.stationHarness);
    // Activity can cancel an idle review while target/engine/memory lookups await.
    // Abort events are not replayed to listeners added after the cancellation.
    if (event.signal?.aborted) throw new Error('HOOK_AGENT_ACTION_CANCELLED');
    const cancellation = new AbortController();
    const abort = () => cancellation.abort();
    event.signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, config.timeoutMs);
    const stream = this.moduleRef.get(GenerateConversationStreamUseCase, { strict: false }).execute({
      agentId: reference.id as UUID,
      projectId: scope.project as UUID,
      accountUserId: scope.user as UUID,
      userPrompt: prompt,
      lifecycleTrigger: 'child',
      parentRunId: event.runId ?? event.operationId,
      hookActionPath: [...path, reference.id],
      ...(config.engineSource === 'conversation'
        ? event.operationKind === 'compression'
          ? { compressionSourceAgentId: scope.agent as UUID }
          : { hookEngineSourceAgentId: scope.agent as UUID }
        : {}),
      ...(explicitModel ? { hookModelOverride: explicitModel } : {}),
      parentConversationId: event.conversationId as UUID | undefined,
      abortSignal: cancellation.signal,
    });
    try {
      const response = await this.readAgentResponse(stream);
      const materialized = materializeSpecializedAssistantOutput(target.ioProfile, response);
      return {
        identity: { agentId: reference.id },
        ...this.delegatedOutput(event, materialized),
      };
    } finally {
      clearTimeout(timeout);
      event.signal?.removeEventListener('abort', abort);
    }
  }

  /** Local-only preflight (no network): agent + contract + engineSource + tools, before the child run starts. */
  private async assertSpecializedAgentReady(target: AgentEntity, engineSource: 'agent' | 'conversation', event: EmittableLifecycleEvent): Promise<void> {
    const sequence = target.executionSequence ?? [];
    let unavailableEngineCount = 0;
    if (engineSource === 'agent') {
      for (const engine of sequence) {
        const exists =
          engine.type === 'model'
            ? await this.dataSource.getRepository(ModelEntity).exist({ where: { id: engine.id as UUID } })
            : await this.dataSource.getRepository(AcpProviderEntity).exist({ where: { id: engine.id as UUID } });
        if (!exists) unavailableEngineCount += 1;
      }
    }
    const grantedToolRefs = target.ioProfile ? await this.grantedToolRefs(target.id) : [];
    assertSpecializedAgentPreflight({
      agent: { id: target.id, ioProfile: target.ioProfile, engineCount: sequence.length, unavailableEngineCount, grantedToolRefs },
      consumer: {
        engineSource,
        ...(event.operationKind ? { operationKind: event.operationKind } : {}),
        ...(event.operationKind === 'compression' ? { expectedContract: { id: CONTEXT_COMPRESSION_CONTRACT_ID, version: 1 } } : {}),
      },
    });
  }

  private async grantedToolRefs(agentId: string): Promise<string[]> {
    const permissions = await this.dataSource
      .getRepository(ToolCallPermissionEntity)
      .find({ where: { agentId: agentId as UUID, kind: ToolCallPermissionKind.TOOL }, relations: { tool: true } });
    return permissions
      .flatMap((permission) => [permission.tool?.ref, permission.tool?.runtimeName, permission.tool?.name])
      .filter((ref): ref is string => Boolean(ref));
  }

  private async executeAgency(
    config: Extract<HookActionConfig, { kind: 'agency' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const reference = config.agency as { id: string };
    const agency = await this.dataSource.getRepository(AgencyEntity).findOneBy({ id: reference.id as UUID });
    if (!agency || (agency.projectId && agency.projectId !== scope.project)) throw new Error('HOOK_AGENCY_NOT_FOUND');
    const path = event.actionPath ?? [scope.agent];
    if (path.includes(reference.id) || path.length >= 8) throw new Error('HOOK_AGENT_RECURSION');
    const basePrompt = this.agentPrompt(config.inputTemplate, event, state);
    const prompt = await this.withDelegatedMemory(basePrompt, config.memoryScope, scope, event.stationHarness);
    const createTask = this.moduleRef.get(CreateTaskUseCase, { strict: false });
    const created = await createTask.execute({
      type: TaskType.AGENCY,
      agencyId: reference.id,
      input: prompt,
      projectId: scope.project === '00000000-0000-0000-0000-000000000000' ? undefined : scope.project,
      executionVenue: 'local',
      // When we await the outcome we start execution ourselves so we can read the terminal result.
      autoStart: !config.awaitResult,
    });
    const taskId = created.task?.id;
    if (!config.awaitResult) return taskId ? { identity: { taskId } } : {};
    if (!taskId) throw new Error('HOOK_AGENCY_TASK_NOT_CREATED');
    const cancellation = new AbortController();
    const abort = () => cancellation.abort();
    event.signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, config.timeoutMs);
    try {
      await this.moduleRef.get(ExecuteTaskUseCase, { strict: false }).execute(taskId);
      const finished = await this.dataSource.getRepository(TaskEntity).findOneBy({ id: taskId as UUID });
      const summary = finished?.terminalOutcome?.summary?.trim() || finished?.output?.trim() || '';
      return { identity: { taskId }, ...this.delegatedOutput(event, summary) };
    } finally {
      clearTimeout(timeout);
      event.signal?.removeEventListener('abort', abort);
    }
  }

  /**
   * Prepends the selected memory scope(s) to a delegated action's prompt. `memoryScope` lets a
   * Hook give the delegated agent/agency a specific memory context: none, user, project, or both.
   */
  private async withDelegatedMemory(
    prompt: string,
    memoryScope: DelegatedMemoryScope,
    scope: { user: string; project: string },
    station: EmittableLifecycleEvent['stationHarness'],
  ): Promise<string> {
    const wantsUser = wantsDelegatedMemory(memoryScope, 'user', station?.userMemory);
    const wantsProject = wantsDelegatedMemory(memoryScope, 'project', station?.projectMemory);
    if (!wantsUser && !wantsProject) return prompt;
    const bundle = await this.memories.buildContext({
      userProfileId: wantsUser ? scope.user : null,
      projectId: wantsProject ? (scope.project as UUID) : null,
      query: prompt,
    });
    const sections: string[] = [];
    if (wantsUser && bundle.userMemory) sections.push(renderMemoryScopeInstructions(bundle.userMemory));
    if (wantsProject && bundle.projectMemory) sections.push(renderMemoryScopeInstructions(bundle.projectMemory));
    const memory = sections.filter((section) => section.trim()).join('\n\n');
    return memory ? `## Delegated memory context\n${memory}\n\n${prompt}` : prompt;
  }

  private parseHookJsonTemplate(template: string, event: EmittableLifecycleEvent, state: Record<string, unknown>): Record<string, unknown> {
    const escaped = this.resolveHookTemplate(template, event, state, { escapeJsonStrings: true });
    try {
      return JSON.parse(escaped) as Record<string, unknown>;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return JSON.parse(this.resolveHookTemplate(template, event, state)) as Record<string, unknown>;
    }
  }

  private resolveHookTemplate(
    template: string,
    event: EmittableLifecycleEvent,
    state: Record<string, unknown>,
    options?: { escapeJsonStrings?: boolean },
  ): string {
    const context = state.context as { query?: string } | undefined;
    const eventJson = buildHookEventJson(event, context);
    const shouldEscape = options?.escapeJsonStrings === true;
    const formatValue = (value: string | undefined): string | undefined =>
      value === undefined ? undefined : shouldEscape ? escapeJsonStringContent(value) : value;
    const eventName = event.eventName ?? resolveEventName(event.boundary, event.phase, event) ?? '';
    const rawToolOutput = formatToolOutputForTemplate(state.toolOutput);
    // Resolve through a brace-free placeholder: the JSON payload itself ends
    // with `}}`, which the prompt-template validator would reject.
    const placeholder = '__LILKA_EVENT_JSON__';
    const resolved = resolveAgentPromptTemplate(String(template).replaceAll('{{event.json}}', placeholder), {
      name: formatValue(eventName) ?? '',
      prompt: formatValue(context?.query),
      toolOutput: formatValue(rawToolOutput),
      conversationId: formatValue(event.conversationId),
    });
    return resolved.replaceAll(placeholder, eventJson);
  }

  private agentPrompt(template: string, event: EmittableLifecycleEvent, state: Record<string, unknown>): string {
    const prompt = this.resolveHookTemplate(template, event, state);
    const context = state.context as { sourceText?: unknown; query?: unknown } | undefined;
    if (event.operationKind === 'compression' && typeof context?.sourceText === 'string')
      return `${prompt}\n\n## Conversation to compress\n${context.sourceText}`;
    if (event.operationKind === 'assembly' && typeof context?.query === 'string') return `${prompt}\n\n## Current user request\n${context.query}`;
    if (event.boundary === 'tool' && (event.phase === 'after' || event.phase === 'error')) {
      const toolOutput = state.toolOutput as unknown;
      const toolError = state.toolError as unknown;
      const detail = typeof toolError === 'string' && toolError ? toolError : JSON.stringify(toolOutput ?? {});
      const heading = event.phase === 'error' ? 'Failed tool call to recover' : 'Tool result to process';
      return `${prompt}\n\n## ${heading} (${event.toolName ?? 'tool'})\n${detail}`;
    }
    return prompt;
  }

  private async readAgentResponse(stream: AsyncGenerator<unknown>): Promise<string> {
    let response = '';
    while (true) {
      const next = await stream.next();
      if (next.done) break;
      const value = next.value;
      const chunk = value as { type?: string; text?: string };
      if (chunk.type !== 'text-delta' || typeof chunk.text !== 'string') continue;
      response += chunk.text;
      if (response.length > 100_000) throw new Error('HOOK_CONTEXT_OUTPUT_TOO_LARGE');
    }
    return response;
  }

  private async executeScript(
    config: Extract<HookActionConfig, { kind: 'script' }>,
    event: EmittableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const reference = config.script as { id: string };
    const registration = await this.scripts.registration(reference.id);
    if (!registration || (registration.skill.originProjectId && registration.skill.originProjectId !== scope.project)) throw new Error('HOOK_SCRIPT_NOT_FOUND');
    const resolved = await this.scripts.resolve(reference.id);
    if (!resolved) throw new Error('HOOK_SCRIPT_NOT_FOUND');
    const scriptPath = resolved.argv[0];
    if (!scriptPath) throw new Error('HOOK_SCRIPT_NOT_FOUND');
    if (!validateScriptArguments(config.args, registration.script.arguments)) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
    const argv = [...resolved.argv, ...config.args];
    const cwd = (await this.worktrees.listProjectWorktrees(scope.project)).workspacePath;
    const sandbox = this.safety.sandboxProcess(cwd, [], [resolved.readRoot ?? dirname(scriptPath)]);
    const result = await ExecHelper.execFile(sandbox.shell, [...sandbox.args, ...argv], {
      cwd,
      timeout: config.timeoutMs,
      maxBuffer: config.outputLimit,
      abortSignal: event.signal,
      env: { ...process.env, ...sandbox.env },
      stdin: this.scriptInput(event, state),
    });
    if (result.exitCode !== 0) throw new Error('HOOK_PROCESS_NON_ZERO_EXIT');
    return this.contextOutput(event, result.stdout);
  }

  private scriptInput(event: EmittableLifecycleEvent, state: Record<string, unknown>): string | undefined {
    if (event.boundary !== 'context' || event.phase !== 'before') return undefined;
    const context = state.context as { sourceText?: unknown; query?: unknown } | undefined;
    if (event.operationKind === 'compression' && typeof context?.sourceText === 'string') return context.sourceText;
    if (event.operationKind === 'assembly' && typeof context?.query === 'string') return context.query;
    return undefined;
  }

  /** Routes a delegated action's textual response to the effect that fits the current event. */
  private delegatedOutput(event: EmittableLifecycleEvent, output: string): ActionExecutionResult {
    if (event.boundary === 'tool' && (event.phase === 'after' || event.phase === 'error') && output.trim()) {
      // The delegated agent/agency analyzed or recovered the tool result: replace the tool output.
      return {
        effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/output', value: output.trim() }] }],
      };
    }
    return this.contextOutput(event, output);
  }

  private contextOutput(event: EmittableLifecycleEvent, output: string): ActionExecutionResult {
    if (event.boundary !== 'context' || event.phase !== 'before' || !output.trim()) return {};
    if (event.operationKind === 'compression') {
      const parsed = parseCompressionAgentOutput(output);
      if (!parsed.ok) throw new Error('HOOK_COMPRESSION_OUTPUT_INVALID');
      return {
        effects: [
          {
            type: 'context.replace',
            target: 'messages',
            contentRef: this.content.put(encodeCompressionPayload(parsed.summary, parsed.meta)),
          },
        ],
      };
    }
    if (event.operationKind !== 'assembly') return {};
    return {
      effects: [
        {
          type: 'context.append',
          section: 'memory',
          contentRef: this.content.put(output.trim()),
        },
      ],
    };
  }

  private async loadAgentsInstructions(
    event: EmittableLifecycleEvent,
    projectId: string,
    context?: { cwd?: string; conversationId?: string; taskId?: string },
  ): Promise<ActionExecutionResult> {
    if (event.operationKind !== 'assembly') return {};
    if (context?.taskId && !context.conversationId) {
      const task = await this.dataSource.getRepository(TaskEntity).findOneBy({ id: context.taskId as UUID });
      if (!task || task.projectId !== projectId) throw new Error('HOOK_TASK_PROJECT_MISMATCH');
      const { value, fileId } = await this.readProjectAgentsInstructions(projectId);
      return this.instructionResult(value, fileId, value ? 'task-loaded' : 'missing');
    }
    if (!context?.conversationId) return {};
    const conversations = this.dataSource.getRepository(ConversationEntity);
    const conversation = await conversations.findOneBy({
      id: context.conversationId as UUID,
    });
    if (!conversation) throw new Error('HOOK_CONVERSATION_NOT_FOUND');
    if (conversation.parentConversationId) {
      return this.instructionResult(conversation.sessionContext?.trim() ?? '', null, 'side-chat-inherited');
    }
    const cwd = context.cwd ?? null;
    const cached = conversation.sessionContext?.trim();
    if (cached && conversation.sessionContextCwd === cwd) {
      return this.instructionResult(cached, `${projectId}:agents.md`, 'cache-hit');
    }
    const { value, fileId } = await this.readProjectAgentsInstructions(projectId);
    await updateConversationState(conversations, conversation.id, {
      sessionContext: value || null,
      sessionContextCwd: cwd,
    });
    return this.instructionResult(value, fileId, value ? 'loaded' : 'missing');
  }

  private async readProjectAgentsInstructions(projectId: string): Promise<{ value: string; fileId: string | null }> {
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as UUID });
    if (!project) throw new Error('HOOK_PROJECT_NOT_FOUND');
    let fileId: string | null = null;
    try {
      const location = await this.portableRoots.resolveForProject(project);
      fileId = `${projectId}:${location.mode}:agents.md`;
      const raw = (await this.portableFiles.readText(location.root, 'agents.md')).trim();
      return {
        value: raw ? `# ${location.mode === 'dedicated' ? 'Harness repository' : '.agents'}/agents.md\n\n${raw}` : '',
        fileId,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return { value: '', fileId };
    }
  }

  private instructionResult(value: string, fileId: string | null, cacheDecision: string): ActionExecutionResult {
    const metadata = { fileId, cacheDecision };
    if (!value) return { metadata };
    return {
      metadata,
      effects: [
        {
          type: 'context.append',
          section: 'instructions',
          contentRef: this.content.put(value),
        },
      ],
    };
  }
}

function memoryExtractionTarget(scope: unknown, projectId: string | undefined, userId: string): { type: 'user' | 'project'; id: string } {
  if (scope === 'user') return { type: 'user', id: userId };
  if (scope !== 'project') throw new Error('HOOK_MEMORY_SCOPE_REQUIRED');
  if (!projectId) throw new Error('HOOK_MEMORY_PROJECT_REQUIRED');
  return { type: 'project', id: projectId };
}

function assertHookToolResult(result: unknown): void {
  if (result && typeof result === 'object' && (('success' in result && result.success === false) || ('error' in result && typeof result.error === 'string'))) {
    throw new Error('HOOK_TOOL_EXECUTION_FAILED');
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function escapeJsonStringContent(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

function unwrapToolOutputEnvelope(toolOutput: unknown): unknown {
  if (isPlainRecord(toolOutput) && 'output' in toolOutput && Object.keys(toolOutput).length === 1) {
    return toolOutput.output;
  }
  return toolOutput;
}

function formatToolOutputForTemplate(toolOutput: unknown): string {
  const value = unwrapToolOutputEnvelope(toolOutput);
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (isPlainRecord(value) && typeof value.output === 'string') return value.output;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return String(value);
}

function extractFilteredHookToolOutput(result: unknown): string {
  if (typeof result === 'string') return result;
  if (!isPlainRecord(result) || !('output' in result) || result.output === null || result.output === undefined) return '';
  if (typeof result.output === 'string') return result.output;
  if (typeof result.output === 'object') {
    try {
      return JSON.stringify(result.output);
    } catch {
      return '';
    }
  }
  return String(result.output);
}

function buildToolOutputPatch(toolOutput: unknown, filtered: string): Array<{ op: 'replace'; path: string; value: string }> {
  if (isPlainRecord(toolOutput) && isPlainRecord(toolOutput.output)) {
    return [{ op: 'replace', path: '/output/output', value: filtered }];
  }
  return [{ op: 'replace', path: '/output', value: filtered }];
}

function orNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function buildHookEventJson(event: EmittableLifecycleEvent, context: { query?: string } | undefined): string {
  const hookEventName = event.eventName ?? resolveEventName(event.boundary, event.phase, event);
  const runId = event.runId ?? event.operationId;
  // biome-ignore-start lint/style/useNamingConvention: external hook stdin JSON contract uses snake_case keys
  return JSON.stringify({
    hook_event_name: orNull(hookEventName),
    boundary: event.boundary,
    phase: event.phase,
    trigger: orNull(event.trigger),
    operation_kind: orNull(event.operationKind),
    tool_name: orNull(event.toolName),
    tool_status: orNull(event.toolStatus),
    conversation_id: orNull(event.conversationId),
    project_id: orNull(event.projectId),
    agent_id: orNull(event.agentId),
    task_id: orNull(event.taskId),
    run_id: orNull(runId),
    prompt: orNull(context?.query),
  });
  // biome-ignore-end lint/style/useNamingConvention: external hook stdin JSON contract uses snake_case keys
}
